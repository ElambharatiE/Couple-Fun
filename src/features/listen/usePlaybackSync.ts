import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { createCoupleChannel, removeChannel } from '@/lib/realtime'
import type { PlayerAdapter, PlayerEvent } from './playerAdapter'
import {
  detectSeek, ECHO_WINDOW_MS, EchoGuard, HEARTBEAT_LATENCY_MS, HEARTBEAT_MS, isNewer, nextTimestamp, normalizeInitialState, parseHeartbeat,
  parseSyncState, planHeartbeat, planSync, targetPositionMs, type Heartbeat, type SyncAction, type SyncState,
} from './syncCore'

export const EMPTY_SYNC_STATE: SyncState = { scope: null, isPlaying: false, positionMs: 0, updatedAtMs: 0, updatedBy: null }

export type PresenceMeta = Record<string, string | number | boolean | null>

export interface PlaybackSyncOptions {
  coupleId: string
  userId: string
  partnerId: string
  /** Realtime channel suffix: `couple:{id}:{suffix}`. */
  channelSuffix: string
  /** True once the persisted row has been loaded (it may still be null when nothing was stored yet). */
  ready: boolean
  initial: SyncState | null
  adapterRef: MutableRefObject<PlayerAdapter | null>
  persist: (state: SyncState) => Promise<void>
  subscribeRemote: (onState: (state: SyncState) => void) => () => void
  onEnded?: (scope: string | null) => void
  /** Extra broadcast events on the same channel (e.g. emoji reactions). */
  onEvent?: (event: string, payload: unknown) => void
  onPersistError?: (error: unknown) => void
  presenceMeta?: PresenceMeta
}

export interface StatePatch {
  scope?: string | null
  isPlaying?: boolean
  positionMs?: number
}

export interface PlaybackSync {
  state: SyncState
  /** Playhead position projected from the shared state, for display before the player is ready. */
  projectedPositionMs: () => number
  partnerPresent: boolean
  /** Presence payload of the partner: `{scope, playing}` plus whatever `presenceMeta` they supplied. */
  partnerMeta: PresenceMeta | null
  connected: boolean
  /** Desired state is "playing" but this browser refused to start (autoplay policy): needs a tap. */
  needsTap: boolean
  clock: { positionMs: number; durationMs: number | null }
  publish: (patch: StatePatch) => void
  resume: () => void
  notifyPlayerEvent: (event: PlayerEvent) => void
  sendEvent: (event: string, payload: unknown) => void
}

const TICK_MS = 400
const MAX_SAMPLE_GAP_MS = 2000
const SCOPE_CHANGE_QUIET_MS = 2500
const PERSIST_DEBOUNCE_MS = 250
const REBROADCAST_MIN_GAP_MS = 3000

interface HeartbeatMessage {
  hb: Heartbeat
  state: SyncState
}

function parseHeartbeatMessage(payload: unknown): HeartbeatMessage | null {
  if (typeof payload !== 'object' || payload === null) return null
  const { hb, state } = payload as { hb?: unknown; state?: unknown }
  const parsedHb = parseHeartbeat(hb)
  const parsedState = parseSyncState(state)
  return parsedHb && parsedState ? { hb: parsedHb, state: parsedState } : null
}

/**
 * Keeps one shared playback state in sync between both partners (see FEATURE_NOTES_TOGETHER.md).
 * It owns the realtime channel, last-writer-wins state, debounced persistence, heartbeats and drift correction;
 * the page only supplies a `PlayerAdapter` and renders the controls.
 */
export function usePlaybackSync(options: PlaybackSyncOptions): PlaybackSync {
  const { coupleId, userId, partnerId, channelSuffix, ready, initial, adapterRef, subscribeRemote } = options

  const [state, setState] = useState<SyncState>(EMPTY_SYNC_STATE)
  const presenceKey = JSON.stringify({ scope: state.scope, playing: state.isPlaying, ...options.presenceMeta })

  const [partnerPresent, setPartnerPresent] = useState(false)
  const [partnerMeta, setPartnerMeta] = useState<PresenceMeta | null>(null)
  const [connected, setConnected] = useState(false)
  const [needsTap, setNeedsTap] = useState(false)
  const [clock, setClock] = useState<{ positionMs: number; durationMs: number | null }>({ positionMs: 0, durationMs: null })

  const optsRef = useRef(options)
  const presenceKeyRef = useRef(presenceKey)
  const stateRef = useRef(state)
  const anchorRef = useRef(0)
  const changedAtRef = useRef(0)
  const pendingApplyRef = useRef(false)
  const playCheckAtRef = useRef(0)
  const lastScopeChangeRef = useRef(0)
  const wasPlayingRef = useRef(false)
  const prevSampleRef = useRef<{ positionMs: number; atMs: number } | null>(null)
  const lastRebroadcastRef = useRef(0)
  const channelRef = useRef<RealtimeChannel | null>(null)
  const subscribedRef = useRef(false)
  const initialisedRef = useRef(false)
  const persistTimerRef = useRef<number | null>(null)
  const persistPendingRef = useRef<SyncState | null>(null)
  const persistingRef = useRef(false)
  const [echo] = useState(() => new EchoGuard())

  useEffect(() => {
    optsRef.current = options
  })

  const commit = useCallback(
    (next: SyncState, anchorMs: number) => {
      const now = Date.now()
      if (next.scope !== stateRef.current.scope) {
        lastScopeChangeRef.current = now
        echo.arm(now, SCOPE_CHANGE_QUIET_MS)
        wasPlayingRef.current = false
      }
      stateRef.current = next
      anchorRef.current = anchorMs
      changedAtRef.current = now
      pendingApplyRef.current = true
      playCheckAtRef.current = next.isPlaying ? now + 2500 : 0
      prevSampleRef.current = null
      setState(next)
    },
    [echo],
  )

  const send = useCallback((event: string, payload: unknown) => {
    if (!subscribedRef.current) return
    void channelRef.current?.send({ type: 'broadcast', event, payload })
  }, [])

  const flushPersist = useCallback(async () => {
    if (persistingRef.current) return
    persistingRef.current = true
    try {
      while (persistPendingRef.current) {
        const next = persistPendingRef.current
        persistPendingRef.current = null
        try {
          await optsRef.current.persist(next)
        } catch (error) {
          optsRef.current.onPersistError?.(error)
        }
      }
    } finally {
      persistingRef.current = false
    }
  }, [])

  const schedulePersist = useCallback(
    (next: SyncState) => {
      persistPendingRef.current = next
      if (persistTimerRef.current !== null) return
      persistTimerRef.current = window.setTimeout(() => {
        persistTimerRef.current = null
        void flushPersist()
      }, PERSIST_DEBOUNCE_MS)
    },
    [flushPersist],
  )

  const shutdownPersist = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    void flushPersist()
  }, [flushPersist])

  const projectedPositionMs = useCallback((): number => {
    const st = stateRef.current
    const a = adapterRef.current
    if (a && st.scope !== null && a.key() === st.scope && a.status() !== 'loading') return a.positionMs()
    return targetPositionMs({ ...st, updatedAtMs: anchorRef.current }, Date.now())
  }, [adapterRef])

  const publish = useCallback(
    (patch: StatePatch) => {
      const cur = stateRef.current
      const now = Date.now()
      const next: SyncState = {
        scope: patch.scope !== undefined ? patch.scope : cur.scope,
        isPlaying: patch.isPlaying ?? cur.isPlaying,
        positionMs: Math.max(0, Math.round(patch.positionMs ?? projectedPositionMs())),
        updatedAtMs: nextTimestamp(now, cur),
        updatedBy: optsRef.current.userId,
      }
      commit(next, now)
      send('state', next)
      schedulePersist(next)
    },
    [commit, projectedPositionMs, schedulePersist, send],
  )

  const receiveRemote = useCallback(
    (incoming: SyncState) => {
      if (!isNewer(incoming, stateRef.current)) return
      commit(incoming, Date.now())
    },
    [commit],
  )

  const runActions = useCallback(
    (a: PlayerAdapter, actions: SyncAction[]) => {
      if (actions.length === 0) return
      const now = Date.now()
      echo.arm(now, ECHO_WINDOW_MS)
      prevSampleRef.current = null
      for (const action of actions) {
        if (action.type === 'seek') a.seekMs(action.toMs)
        else if (action.type === 'play') a.play()
        else a.pause()
      }
    },
    [echo],
  )

  const applyDesired = useCallback(
    (a: PlayerAdapter) => {
      const st = stateRef.current
      const status = a.status()
      const local = { positionMs: a.positionMs(), isPlaying: status === 'playing' || status === 'buffering' }
      runActions(a, planSync({ desired: { ...st, updatedAtMs: anchorRef.current }, nowMs: Date.now(), local, durationMs: a.durationMs() }))
    },
    [runActions],
  )

  const tick = useCallback(() => {
    const a = adapterRef.current
    const st = stateRef.current
    const now = Date.now()
    if (!a || st.scope === null || a.key() !== st.scope || a.status() === 'loading') {
      prevSampleRef.current = null
      return
    }
    const status = a.status()
    const positionMs = a.positionMs()
    const durationMs = a.durationMs()
    setClock((c) => (c.positionMs === positionMs && c.durationMs === durationMs ? c : { positionMs, durationMs }))
    if (status === 'playing') {
      wasPlayingRef.current = true
      playCheckAtRef.current = 0
      setNeedsTap(false)
    } else if (!st.isPlaying) {
      setNeedsTap(false)
    } else if (status !== 'buffering' && status !== 'ended' && playCheckAtRef.current > 0 && now > playCheckAtRef.current) {
      setNeedsTap(true)
    }

    if (pendingApplyRef.current) {
      pendingApplyRef.current = false
      applyDesired(a)
      return
    }
    if (echo.isActive(now)) {
      prevSampleRef.current = null
      return
    }
    const sample = { positionMs, atMs: now }
    const prev = prevSampleRef.current
    prevSampleRef.current = sample
    if (prev && sample.atMs - prev.atMs <= MAX_SAMPLE_GAP_MS && detectSeek(prev, sample, status === 'playing')) {
      publish({ positionMs })
    }
  }, [adapterRef, applyDesired, echo, publish])

  const notifyPlayerEvent = useCallback(
    (event: PlayerEvent) => {
      const now = Date.now()
      const st = stateRef.current
      const a = adapterRef.current
      const inScope = !!a && st.scope !== null && a.key() === st.scope
      if (event === 'playing') {
        wasPlayingRef.current = true
        if (inScope && !st.isPlaying && !echo.isActive(now)) publish({ isPlaying: true })
      } else if (event === 'paused') {
        const wasPlaying = wasPlayingRef.current
        wasPlayingRef.current = false
        // A pause only counts as a user action if the player was really playing before (not a blocked autoplay).
        if (inScope && wasPlaying && st.isPlaying && !echo.isActive(now)) publish({ isPlaying: false })
      } else if (event === 'ended') {
        if (inScope && now - lastScopeChangeRef.current > SCOPE_CHANGE_QUIET_MS) optsRef.current.onEnded?.(st.scope)
      }
    },
    [adapterRef, echo, publish],
  )

  const resume = useCallback(() => {
    const a = adapterRef.current
    setNeedsTap(false)
    pendingApplyRef.current = false
    playCheckAtRef.current = Date.now() + 2500
    if (!a) return
    const st = stateRef.current
    if (st.scope === null || a.key() !== st.scope) return
    // Runs inside the user's tap so the browser allows audio.
    applyDesired(a)
    if (stateRef.current.isPlaying) a.play()
  }, [adapterRef, applyDesired])

  const sendEvent = useCallback((event: string, payload: unknown) => send(event, payload), [send])

  useEffect(() => {
    const id = window.setInterval(tick, TICK_MS)
    return () => window.clearInterval(id)
  }, [tick])

  useEffect(() => {
    if (!ready || initialisedRef.current) return
    initialisedRef.current = true
    if (initial && isNewer(initial, stateRef.current)) {
      const normalized = normalizeInitialState(initial, Date.now())
      commit(normalized, normalized.updatedAtMs)
    }
  }, [ready, initial, commit])

  useEffect(() => subscribeRemote(receiveRemote), [subscribeRemote, receiveRemote])

  useEffect(() => shutdownPersist, [shutdownPersist])

  useEffect(() => {
    const heartbeat = () => {
      const a = adapterRef.current
      const st = stateRef.current
      if (!a || st.scope === null || a.key() !== st.scope || a.status() !== 'playing') return
      const hb: Heartbeat = { scope: st.scope, isPlaying: true, positionMs: a.positionMs(), sentAtMs: Date.now(), by: optsRef.current.userId }
      send('hb', { hb, state: st } satisfies HeartbeatMessage)
    }

    const channel = createCoupleChannel(coupleId, channelSuffix, { presenceKey: userId })
    channelRef.current = channel

    const handleHeartbeat = (msg: HeartbeatMessage) => {
      const { hb, state: theirs } = msg
      if (hb.by === userId) return
      const mine = stateRef.current
      if (isNewer(theirs, mine)) {
        // We missed (or never loaded) their latest state: adopt it, using their live position.
        commit({ ...theirs, isPlaying: hb.isPlaying, positionMs: hb.positionMs + (hb.isPlaying ? HEARTBEAT_LATENCY_MS : 0) }, Date.now())
        return
      }
      if (theirs.scope !== mine.scope || theirs.isPlaying !== mine.isPlaying) {
        const now = Date.now()
        if (now - lastRebroadcastRef.current > REBROADCAST_MIN_GAP_MS) {
          lastRebroadcastRef.current = now
          send('state', mine)
        }
        return
      }
      const a = adapterRef.current
      // Only the writer of the current state leads; the follower corrects drift against its heartbeat.
      if (!a || mine.scope === null || a.key() !== mine.scope || a.status() === 'loading' || mine.updatedBy !== hb.by) return
      const status = a.status()
      runActions(a, planHeartbeat(hb, { positionMs: a.positionMs(), isPlaying: status === 'playing' || status === 'buffering' }))
    }

    channel
      .on('broadcast', { event: '*' }, ({ event, payload }: { event: string; payload?: unknown }) => {
        if (event === 'state') {
          const incoming = parseSyncState(payload)
          if (incoming) receiveRemote(incoming)
        } else if (event === 'hb') {
          const msg = parseHeartbeatMessage(payload)
          if (msg) handleHeartbeat(msg)
        } else if (event === 'hello') {
          const st = stateRef.current
          if (st.updatedAtMs > 0) send('state', st)
          heartbeat()
        } else {
          optsRef.current.onEvent?.(event, payload)
        }
      })
      .on('presence', { event: 'sync' }, () => {
        const presence = channel.presenceState() as Record<string, Array<PresenceMeta>>
        const metas = presence[partnerId] ?? []
        setPartnerPresent(metas.length > 0)
        setPartnerMeta(metas.length > 0 ? metas[metas.length - 1] : null)
      })
      .subscribe((status) => {
        const ok = status === 'SUBSCRIBED'
        subscribedRef.current = ok
        setConnected(ok)
        if (!ok) return
        void channel.track({ user_id: userId, ...(JSON.parse(presenceKeyRef.current) as PresenceMeta) })
        send('hello', { by: userId })
      })

    const beat = window.setInterval(heartbeat, HEARTBEAT_MS)
    return () => {
      window.clearInterval(beat)
      subscribedRef.current = false
      channelRef.current = null
      setConnected(false)
      setPartnerPresent(false)
      setPartnerMeta(null)
      removeChannel(channel)
    }
  }, [coupleId, userId, partnerId, channelSuffix, adapterRef, commit, receiveRemote, runActions, send])

  useEffect(() => {
    presenceKeyRef.current = presenceKey
    if (subscribedRef.current) void channelRef.current?.track({ user_id: userId, ...(JSON.parse(presenceKey) as PresenceMeta) })
  }, [presenceKey, userId])

  return { state, projectedPositionMs, partnerPresent, partnerMeta, connected, needsTap, clock, publish, resume, notifyPlayerEvent, sendEvent }
}
