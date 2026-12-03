import type { ChangeRecord, DbRole, DemoDatabase } from './database'
import { DemoUnsupportedError, guardUnsupported } from './errors'
import { parseList, toParam } from './sqlBuilder'

type Json = Record<string, unknown>

export interface ChannelConfig {
  private?: boolean
  broadcast?: { self?: boolean; ack?: boolean }
  presence?: { key?: string }
}

interface PostgresFilter {
  event: string
  schema?: string
  table?: string
  filter?: string
}

interface Binding {
  type: 'postgres_changes' | 'broadcast' | 'presence'
  filter: Json
  callback: (payload: unknown) => void
}

type SubscribeCallback = (status: 'SUBSCRIBED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | 'CLOSED', error?: Error) => void

interface PresenceEntry {
  id: string
  key: string
  state: Json
}

type Envelope =
  | { kind: 'broadcast'; topic: string; event: string; payload: unknown }
  | { kind: 'presence'; topic: string; id: string; key: string; state: Json | null }
  | { kind: 'hello' }
  | { kind: 'bye' }

const BRIDGE_NAME = 'true-lover-demo-realtime'

export interface HubOptions {
  db: () => Promise<DemoDatabase>
  role: () => DbRole
  /** Mirror broadcast/presence to other tabs of the same origin (default: only in a browser window). */
  bridge?: boolean
}

function parseFilter(filter: string): { column: string; op: string; value: string } | null {
  const m = /^([A-Za-z_][A-Za-z0-9_]*)=(eq|neq|lt|lte|gt|gte|in)\.(.*)$/s.exec(filter)
  return m ? { column: m[1], op: m[2], value: m[3] } : null
}

function matchesFilter(filter: string | undefined, record: Json): boolean {
  if (!filter) return true
  const parsed = parseFilter(filter)
  if (!parsed) return true
  const raw = record[parsed.column]
  if (raw === undefined || raw === null) return false
  const actual = String(raw)
  if (parsed.op === 'in') return parseList(parsed.value).includes(actual)
  if (parsed.op === 'eq') return actual === parsed.value
  if (parsed.op === 'neq') return actual !== parsed.value
  const a = Number(actual)
  const b = Number(parsed.value)
  const numeric = !Number.isNaN(a) && !Number.isNaN(b)
  const cmp = numeric ? a - b : actual.localeCompare(parsed.value)
  if (parsed.op === 'lt') return cmp < 0
  if (parsed.op === 'lte') return cmp <= 0
  if (parsed.op === 'gt') return cmp > 0
  return cmp >= 0
}

/** One supabase-js style `RealtimeChannel`. */
export class DemoChannel {
  readonly topic: string
  readonly bindings: Binding[] = []
  readonly id: string
  joined = false
  tracked: Json | null = null
  private statusCallback: SubscribeCallback | null = null

  constructor(
    private readonly hub: RealtimeHub,
    readonly name: string,
    readonly config: ChannelConfig,
    id: string,
  ) {
    this.topic = `realtime:${name}`
    this.id = id
  }

  get state(): string {
    return this.joined ? 'joined' : 'closed'
  }

  get presenceKey(): string {
    return this.config.presence?.key || this.id
  }

  on(type: string, filter: Json, callback: (payload: unknown) => void): this {
    if (type !== 'postgres_changes' && type !== 'broadcast' && type !== 'presence') {
      throw new DemoUnsupportedError(`channel.on("${type}")`)
    }
    this.bindings.push({ type, filter, callback })
    return this
  }

  subscribe(callback?: SubscribeCallback): this {
    this.statusCallback = callback ?? null
    void this.hub.join(this).then(
      (error) => {
        if (error) this.statusCallback?.('CHANNEL_ERROR', error)
        else this.statusCallback?.('SUBSCRIBED')
      },
      (error: unknown) => this.statusCallback?.('CHANNEL_ERROR', error instanceof Error ? error : new Error(String(error))),
    )
    return this
  }

  async unsubscribe(): Promise<'ok'> {
    this.hub.leave(this)
    this.statusCallback?.('CLOSED')
    return 'ok'
  }

  async send(message: { type: string; event?: string; payload?: unknown }): Promise<'ok' | 'error'> {
    if (message.type === 'broadcast' && message.event) {
      if (!this.joined) return 'error'
      this.hub.broadcast(this, message.event, message.payload)
      return 'ok'
    }
    throw new DemoUnsupportedError(`channel.send({ type: "${message.type}" })`)
  }

  async track(state: Json): Promise<'ok'> {
    this.hub.track(this, state)
    return 'ok'
  }

  async untrack(): Promise<'ok'> {
    this.hub.track(this, null)
    return 'ok'
  }

  presenceState(): Record<string, Json[]> {
    return this.hub.presenceStateFor(this.name)
  }
}

export class RealtimeHub {
  private readonly channels = new Set<DemoChannel>()
  private readonly created = new Map<string, DemoChannel>()
  private readonly remote = new Map<string, Map<string, PresenceEntry>>()
  private dispatchTail: Promise<void> = Promise.resolve()
  private nextId = 1
  private readonly tab = crypto.randomUUID()
  private bridge: BroadcastChannel | null = null

  constructor(private readonly options: HubOptions) {
    const wantsBridge = options.bridge ?? typeof window !== 'undefined'
    if (wantsBridge && typeof BroadcastChannel !== 'undefined') {
      this.bridge = new BroadcastChannel(BRIDGE_NAME)
      this.bridge.onmessage = (event: MessageEvent<{ tab: string; msg: Envelope }>) => this.onRemote(event.data)
      this.post({ kind: 'hello' })
      if (typeof window !== 'undefined') window.addEventListener('pagehide', () => this.post({ kind: 'bye' }))
    }
  }

  /** Creates a channel (not yet subscribed). Returns the guarded object handed to app code. */
  create(name: string, config: ChannelConfig = {}): DemoChannel {
    const channel = new DemoChannel(this, name, config, `${this.tab.slice(0, 8)}-${this.nextId}`)
    this.nextId += 1
    this.created.set(channel.id, channel)
    return guardUnsupported(channel, `channel("${name}")`)
  }

  getChannels(): DemoChannel[] {
    return [...this.created.values()]
  }

  async removeChannel(channel: DemoChannel): Promise<'ok'> {
    const raw = this.created.get(channel.id)
    if (raw) {
      this.leave(raw)
      this.created.delete(raw.id)
    }
    return 'ok'
  }

  async removeAllChannels(): Promise<'ok'[]> {
    return Promise.all([...this.created.values()].map((c) => this.removeChannel(c)))
  }

  /** Waits until all queued postgres_changes deliveries have been dispatched (useful in tests). */
  idle(): Promise<void> {
    return this.dispatchTail
  }

  dispose(): void {
    this.channels.forEach((c) => this.leave(c))
    this.post({ kind: 'bye' })
    this.bridge?.close()
    this.bridge = null
  }

  /** Authorizes private channels, then registers the channel. Resolves to an error when not allowed. */
  async join(channel: DemoChannel): Promise<Error | null> {
    if (channel.config.private) {
      const role = this.options.role()
      if (role.kind !== 'user') return new Error('Unauthorized: sign in to join a private channel')
      const db = await this.options.db()
      try {
        const rows = await db.run(role, (tx) =>
          tx.query<{ ok: boolean | null }>(`select public.is_couple_member(public.topic_couple_id($1)) as ok`, [channel.name]),
        )
        if (!rows[0]?.ok) return new Error(`Unauthorized: You do not have permissions to read from this Channel topic: ${channel.name}`)
      } catch (error) {
        return error instanceof Error ? error : new Error(String(error))
      }
    }
    channel.joined = true
    this.channels.add(channel)
    if (channel.tracked) this.track(channel, channel.tracked)
    return null
  }

  leave(channel: DemoChannel): void {
    if (channel.tracked) this.track(channel, null)
    channel.joined = false
    this.channels.delete(channel)
  }

  // --- broadcast -----------------------------------------------------------------------------

  broadcast(from: DemoChannel, event: string, payload: unknown): void {
    this.deliverBroadcast(from.name, event, payload, from)
    this.post({ kind: 'broadcast', topic: from.name, event, payload })
  }

  private deliverBroadcast(topic: string, event: string, payload: unknown, from?: DemoChannel): void {
    for (const channel of this.channels) {
      if (channel.name !== topic) continue
      if (channel === from && !channel.config.broadcast?.self) continue
      for (const binding of channel.bindings) {
        if (binding.type !== 'broadcast') continue
        const wanted = binding.filter.event
        if (wanted !== '*' && wanted !== event) continue
        this.safely(() => binding.callback({ type: 'broadcast', event, payload }))
      }
    }
  }

  // --- presence ------------------------------------------------------------------------------

  private entries(topic: string): PresenceEntry[] {
    const list: PresenceEntry[] = []
    for (const channel of this.channels) {
      if (channel.name === topic && channel.tracked) {
        list.push({ id: channel.id, key: channel.presenceKey, state: channel.tracked })
      }
    }
    for (const entry of this.remote.get(topic)?.values() ?? []) list.push(entry)
    return list
  }

  presenceStateFor(topic: string): Record<string, Json[]> {
    const grouped: Record<string, Json[]> = {}
    for (const entry of this.entries(topic)) {
      ;(grouped[entry.key] ??= []).push({ ...entry.state, presence_ref: entry.id })
    }
    return grouped
  }

  track(channel: DemoChannel, state: Json | null): void {
    const before = this.entries(channel.name)
    channel.tracked = state
    this.firePresence(channel.name, before)
    this.post({ kind: 'presence', topic: channel.name, id: channel.id, key: channel.presenceKey, state })
  }

  private firePresence(topic: string, before: PresenceEntry[]): void {
    const after = this.entries(topic)
    const find = (list: PresenceEntry[], id: string) => list.find((e) => e.id === id)
    const left = before.filter((b) => {
      const now = find(after, b.id)
      return !now || now.state !== b.state
    })
    const joined = after.filter((a) => {
      const was = find(before, a.id)
      return !was || was.state !== a.state
    })
    const metas = (key: string): Json[] => this.presenceStateFor(topic)[key] ?? []
    for (const channel of this.channels) {
      if (channel.name !== topic) continue
      for (const binding of channel.bindings) {
        if (binding.type !== 'presence') continue
        const event = binding.filter.event
        if (event === 'leave') {
          for (const e of left) {
            this.safely(() =>
              binding.callback({ event: 'leave', key: e.key, leftPresences: [{ ...e.state, presence_ref: e.id }], currentPresences: metas(e.key) }),
            )
          }
        } else if (event === 'join') {
          for (const e of joined) {
            this.safely(() =>
              binding.callback({ event: 'join', key: e.key, newPresences: [{ ...e.state, presence_ref: e.id }], currentPresences: metas(e.key) }),
            )
          }
        } else if (event === 'sync' && (left.length > 0 || joined.length > 0)) {
          this.safely(() => binding.callback(undefined))
        }
      }
    }
  }

  // --- cross-tab bridge ----------------------------------------------------------------------

  private post(msg: Envelope): void {
    this.bridge?.postMessage({ tab: this.tab, msg })
  }

  private onRemote(data: { tab: string; msg: Envelope }): void {
    if (data.tab === this.tab) return
    const { msg } = data
    if (msg.kind === 'broadcast') {
      this.deliverBroadcast(msg.topic, msg.event, msg.payload)
    } else if (msg.kind === 'presence') {
      const before = this.entries(msg.topic)
      const map = this.remote.get(msg.topic) ?? new Map<string, PresenceEntry>()
      const id = `${data.tab.slice(0, 8)}-${msg.id}`
      if (msg.state) map.set(id, { id, key: msg.key, state: msg.state })
      else map.delete(id)
      this.remote.set(msg.topic, map)
      this.firePresence(msg.topic, before)
    } else if (msg.kind === 'hello') {
      for (const channel of this.channels) {
        if (channel.tracked) this.post({ kind: 'presence', topic: channel.name, id: channel.id, key: channel.presenceKey, state: channel.tracked })
      }
    } else {
      const prefix = `${data.tab.slice(0, 8)}-`
      for (const [topic, map] of this.remote) {
        const before = this.entries(topic)
        for (const id of [...map.keys()]) if (id.startsWith(prefix)) map.delete(id)
        this.firePresence(topic, before)
      }
    }
  }

  // --- postgres_changes ----------------------------------------------------------------------

  /** Queues delivery of committed changes to matching subscribers (RLS is re-checked as the current user). */
  dispatchChanges(changes: ChangeRecord[]): void {
    this.dispatchTail = this.dispatchTail.then(() => this.process(changes)).catch((e: unknown) => console.error('[demo] realtime dispatch failed', e))
  }

  private async process(changes: ChangeRecord[]): Promise<void> {
    const role = this.options.role()
    if (role.kind !== 'user') return
    const db = await this.options.db()
    for (const change of changes) {
      const targets: { binding: Binding }[] = []
      const info = await db.tableInfo(change.table)
      const oldRecord: Json =
        change.op === 'INSERT'
          ? {}
          : info.replicaFull
            ? (change.oldRow ?? {})
            : Object.fromEntries(info.primaryKey.map((k) => [k, change.oldRow?.[k]]))
      const newRecord: Json = change.op === 'DELETE' ? {} : (change.newRow ?? {})
      const subject = change.op === 'DELETE' ? oldRecord : newRecord
      for (const channel of this.channels) {
        for (const binding of channel.bindings) {
          if (binding.type !== 'postgres_changes') continue
          const f = binding.filter as unknown as PostgresFilter
          if (f.schema && f.schema !== 'public') continue
          if (f.table && f.table !== '*' && f.table !== change.table) continue
          if (f.event !== '*' && f.event !== change.op) continue
          if (!matchesFilter(f.filter, subject)) continue
          targets.push({ binding })
        }
      }
      if (targets.length === 0) continue
      if (change.op !== 'DELETE') {
        const row = change.newRow ?? {}
        const where = info.primaryKey.map((k, i) => `_t."${k}" = $${i + 1}`).join(' and ')
        const visible = await db.run(role, (tx) =>
          tx.query(`select 1 from public."${change.table}" as _t where ${where}`, info.primaryKey.map((k) => toParam(row[k]))),
        )
        if (visible.length === 0) continue
      }
      const payload = {
        schema: 'public',
        table: change.table,
        commit_timestamp: new Date().toISOString(),
        eventType: change.op,
        new: newRecord,
        old: oldRecord,
        errors: null,
      }
      for (const { binding } of targets) this.safely(() => binding.callback(payload))
    }
  }

  private safely(fn: () => void): void {
    try {
      fn()
    } catch (error) {
      console.error('[demo] realtime listener failed', error)
    }
  }
}
