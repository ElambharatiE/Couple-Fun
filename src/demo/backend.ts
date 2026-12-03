import { DemoAuth } from './auth'
import { createIndexedDbBlobStore, createMemoryBlobStore, type BlobStore } from './blobStore'
import { DemoDatabase } from './database'
import { guardUnsupported } from './errors'
import { createDemoFunctions } from './functions'
import { createKeyValueStore, type KeyValueStore } from './kv'
import { Mailbox } from './mailbox'
import { createQueryBuilder, createRpcBuilder } from './postgrest'
import { QueryExecutor } from './queryExecutor'
import { RealtimeHub, type ChannelConfig, type DemoChannel } from './realtime'
import { seedIfEmpty, seedRandomPair, type SeededPair } from './seed'
import { DemoStorage } from './storage'
import type { DbRole } from './database'

export interface BackendOptions {
  /** Persist to IndexedDB (default true; ignored where IndexedDB does not exist). */
  persist?: boolean
  /** Seed Alex and Sam on first run (default true). */
  seed?: boolean
  /** Share broadcast/presence with other tabs (default: in browser windows only). */
  bridge?: boolean
  /** Reload the page after switching users / resetting (default: in browser windows only). */
  reload?: boolean
}

export interface DemoAccount {
  id: string
  email: string
  displayName: string
}

/** Everything behind the demo client: database, auth, storage, realtime and the helpers used by the demo tools. */
export class DemoBackend {
  readonly store: KeyValueStore
  readonly mailbox: Mailbox
  readonly auth: DemoAuth
  readonly storage: DemoStorage
  readonly hub: RealtimeHub
  /** The object that is handed to the app as its supabase client. */
  readonly client: object

  private dbPromise: Promise<DemoDatabase> | null = null
  private blobPromise: Promise<BlobStore> | null = null
  private readonly executor: QueryExecutor
  private readonly reload: boolean

  constructor(private readonly options: BackendOptions = {}) {
    this.reload = options.reload ?? typeof window !== 'undefined'
    this.store = createKeyValueStore()
    this.mailbox = new Mailbox(this.store)
    const db = () => this.db()
    const role = (): DbRole => {
      const id = this.auth.currentUserId()
      return id ? { kind: 'user', id } : { kind: 'anon' }
    }
    this.auth = new DemoAuth({ db, store: this.store, mailbox: this.mailbox })
    this.executor = new QueryExecutor(db, () => this.auth.currentUserId())
    this.storage = new DemoStorage({ db, blobs: () => this.blobs(), role })
    this.hub = new RealtimeHub({ db, role, bridge: options.bridge })
    const functions = createDemoFunctions({ db, auth: this.auth, storage: this.storage })
    this.client = guardUnsupported(
      {
        from: (table: string) => createQueryBuilder(this.executor, table),
        rpc: (fn: string, args?: Record<string, unknown>) => createRpcBuilder(this.executor, fn, args),
        channel: (name: string, config?: { config?: ChannelConfig }) => this.hub.create(name, config?.config),
        removeChannel: (channel: DemoChannel) => this.hub.removeChannel(channel),
        removeAllChannels: () => this.hub.removeAllChannels(),
        getChannels: () => this.hub.getChannels(),
        auth: this.auth.api,
        storage: { from: (bucket: string) => this.storage.from(bucket) },
        functions,
      },
      'supabase client',
    )
  }

  /** Opens (once) the database, wires realtime and seeds first-run data. */
  db(): Promise<DemoDatabase> {
    this.dbPromise ??= (async () => {
      const database = await DemoDatabase.open({ persist: this.options.persist ?? true })
      database.onChanges((changes) => this.hub.dispatchChanges(changes))
      if (this.options.seed ?? true) await seedIfEmpty(database)
      return database
    })()
    return this.dbPromise
  }

  private blobs(): Promise<BlobStore> {
    this.blobPromise ??= this.db().then((db) => (db.persistent ? createIndexedDbBlobStore() : createMemoryBlobStore()))
    return this.blobPromise
  }

  async isPersistent(): Promise<boolean> {
    return (await this.db()).persistent
  }

  /** Accounts that exist in the demo database (for the user switcher). */
  async listAccounts(): Promise<DemoAccount[]> {
    const db = await this.db()
    return db.run({ kind: 'service' }, (tx) =>
      tx.query<{ id: string; email: string; display_name: string }>(
        `select u.id, u.email, coalesce(p.display_name, u.email) as display_name
           from auth.users u left join public.profiles p on p.id = u.id
          where u.email is not null order by u.created_at, u.email`,
      ).then((rows) => rows.map((r) => ({ id: r.id, email: r.email, displayName: r.display_name }))),
    )
  }

  async switchUser(userId: string): Promise<void> {
    await this.auth.signInAsUser(userId)
    if (this.reload) window.location.reload()
  }

  async seedPair(): Promise<SeededPair> {
    return seedRandomPair(await this.db())
  }

  /** Erases the database, blobs and demo session, then reloads so the app starts from the seed data again. */
  async reset(): Promise<void> {
    const db = await this.db()
    this.auth.forgetSession()
    this.storage.dispose()
    this.hub.dispose()
    const blobs = await this.blobs()
    await blobs.clear()
    this.store.clear()
    await db.destroy()
    if (this.reload) window.location.reload()
  }
}
