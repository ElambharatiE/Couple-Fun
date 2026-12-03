import { PGlite, type Transaction } from '@electric-sql/pglite'
import { DEMO_SCHEMA_SQL, INSTALL_CHANGE_TRIGGERS_SQL } from './demoSchema'
import { loadMigrations } from './migrations'
import { STUBS_SQL } from './stubs.sql'
import type { RpcShape } from './sqlBuilder'

export type DbRole = { kind: 'service' } | { kind: 'anon' } | { kind: 'user'; id: string }

export interface DbTx {
  query<T = Record<string, unknown>>(sql: string, params?: readonly (string | null)[]): Promise<T[]>
  exec(sql: string): Promise<void>
}

export interface ChangeRecord {
  table: string
  op: 'INSERT' | 'UPDATE' | 'DELETE'
  newRow: Record<string, unknown> | null
  oldRow: Record<string, unknown> | null
}

export interface TableInfo {
  primaryKey: string[]
  /** True when the table publishes full old rows (replica identity full). */
  replicaFull: boolean
  published: boolean
}

export interface FunctionInfo {
  shape: RpcShape
  /** Input parameter name -> Postgres type name. */
  params: Record<string, string>
}

export interface OpenOptions {
  /** Persist to IndexedDB when available (default true). Always in-memory under node/vitest. */
  persist?: boolean
  name?: string
}

export const DEFAULT_DB_NAME = 'true-lover-demo'
const LOCK_NAME = 'true-lover-demo-db'

function fnv1a(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16)
}

async function acquirePersistenceLock(): Promise<boolean> {
  const locks = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { locks?: LockManager }).locks
  if (!locks) return true
  return new Promise<boolean>((resolve) => {
    void locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => {
      resolve(lock !== null)
      // Hold the lock for the lifetime of the tab so other tabs fall back to memory.
      return lock ? new Promise<void>(() => undefined) : undefined
    })
  })
}

export async function deleteIndexedDb(name: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  const candidates = new Set([`/pglite/${name}`, name])
  const listing = (indexedDB as IDBFactory & { databases?: () => Promise<IDBDatabaseInfo[]> }).databases
  if (listing) {
    for (const info of await listing.call(indexedDB)) if (info.name?.includes(name)) candidates.add(info.name)
  }
  await Promise.all(
    [...candidates].map(
      (db) =>
        new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase(db)
          req.onsuccess = () => resolve()
          req.onerror = () => resolve()
          req.onblocked = () => resolve()
        }),
    ),
  )
}

function wrapTx(tx: Transaction): DbTx {
  return {
    async query<T>(sql: string, params?: readonly (string | null)[]) {
      const res = await tx.query<T>(sql, params ? [...params] : [])
      return res.rows
    },
    async exec(sql: string) {
      await tx.exec(sql)
    },
  }
}

/**
 * The demo Postgres (PGlite) with the project's real migrations. Every operation runs through a single
 * FIFO queue (PGlite is single-connection) inside one transaction, as the requested role, so RLS applies exactly
 * as it would behind PostgREST.
 */
export class DemoDatabase {
  readonly persistent: boolean
  private pg: PGlite
  private tail: Promise<unknown> = Promise.resolve()
  private listener: ((changes: ChangeRecord[]) => void) | null = null
  private readonly tableCache = new Map<string, TableInfo>()
  private readonly functionCache = new Map<string, FunctionInfo[]>()
  private readonly name: string
  private closed = false

  private constructor(pg: PGlite, persistent: boolean, name: string) {
    this.pg = pg
    this.persistent = persistent
    this.name = name
  }

  static async open(options: OpenOptions = {}): Promise<DemoDatabase> {
    const name = options.name ?? DEFAULT_DB_NAME
    const wantPersist = (options.persist ?? true) && typeof indexedDB !== 'undefined'
    const persistent = wantPersist && (await acquirePersistenceLock())
    const migrations = await loadMigrations()
    const schemaHash = fnv1a([STUBS_SQL, DEMO_SCHEMA_SQL, ...migrations.map((m) => m.name + m.sql)].join('\u0000'))
    const create = () => new PGlite(persistent ? `idb://${name}` : undefined)

    let pg = create()
    await pg.waitReady
    const state = await pg.query<{ installed: boolean; has_meta: boolean }>(
      `select to_regnamespace('auth') is not null as installed, to_regclass('demo.meta') is not null as has_meta`,
    )
    const { installed, has_meta: hasMeta } = state.rows[0]
    let hash: string | null = null
    if (hasMeta) {
      const found = await pg.query<{ value: string }>(`select value from demo.meta where key = 'schema_hash'`)
      hash = found.rows[0]?.value ?? null
    }
    if (installed && hash !== schemaHash) {
      console.info('[demo] Database schema changed; rebuilding the demo database.')
      await pg.close()
      await deleteIndexedDb(name)
      pg = create()
      await pg.waitReady
    }
    const db = new DemoDatabase(pg, persistent, name)
    if (!installed || hash !== schemaHash) {
      await pg.exec(STUBS_SQL)
      await pg.exec(DEMO_SCHEMA_SQL)
      for (const migration of migrations) {
        try {
          await pg.exec(migration.sql)
        } catch (error) {
          throw new Error(`Migration ${migration.name} failed: ${(error as Error).message}`, { cause: error })
        }
      }
      await pg.exec(INSTALL_CHANGE_TRIGGERS_SQL)
      await pg.query(`insert into demo.meta (key, value) values ('schema_hash', $1)`, [schemaHash])
    }
    return db
  }

  /** Receives committed row changes of published tables (outside the queue). */
  onChanges(listener: ((changes: ChangeRecord[]) => void) | null): void {
    this.listener = listener
  }

  /** Runs `fn` in a transaction as `role`. `write: true` also drains the realtime change log after commit. */
  run<T>(role: DbRole, fn: (tx: DbTx) => Promise<T>, options: { write?: boolean } = {}): Promise<T> {
    const job = this.tail.then(() => this.execute(role, fn, options.write ?? false))
    this.tail = job.then(
      () => undefined,
      () => undefined,
    )
    return job
  }

  private async execute<T>(role: DbRole, fn: (tx: DbTx) => Promise<T>, write: boolean): Promise<T> {
    if (this.closed) throw new Error('The demo database is closed.')
    let changes: ChangeRecord[] = []
    const value = await this.pg.transaction(async (tx) => {
      if (role.kind === 'user') {
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [role.id])
        await tx.exec('set local role authenticated')
      } else if (role.kind === 'anon') {
        await tx.exec('set local role anon')
      }
      const result = await fn(wrapTx(tx))
      if (write) {
        if (role.kind !== 'service') await tx.exec('reset role')
        const drained = await tx.query<{ tbl: string; op: ChangeRecord['op']; new_row: Record<string, unknown> | null; old_row: Record<string, unknown> | null }>(
          `with d as (delete from demo.change_log returning *) select * from d order by id`,
        )
        changes = drained.rows.map((r) => ({ table: r.tbl, op: r.op, newRow: r.new_row, oldRow: r.old_row }))
      }
      return result
    })
    if (changes.length > 0 && this.listener) {
      const listener = this.listener
      queueMicrotask(() => listener(changes))
    }
    return value
  }

  async tableInfo(table: string): Promise<TableInfo> {
    const cached = this.tableCache.get(table)
    if (cached) return cached
    const info = await this.run({ kind: 'service' }, async (tx) => {
      const pk = await tx.query<{ attname: string }>(
        `select a.attname
           from pg_index i
           join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
          where i.indrelid = to_regclass('public.' || quote_ident($1)) and i.indisprimary
          order by array_position(i.indkey::int2[], a.attnum)`,
        [table],
      )
      const meta = await tx.query<{ replica_full: boolean | null; published: boolean }>(
        `select (select c.relreplident = 'f' from pg_class c where c.oid = to_regclass('public.' || quote_ident($1))) as replica_full,
                exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = $1) as published`,
        [table],
      )
      return { primaryKey: pk.map((r) => r.attname), replicaFull: meta[0].replica_full === true, published: meta[0].published }
    })
    this.tableCache.set(table, info)
    return info
  }

  /** Overloads of a public function (empty when it does not exist). */
  async functionInfo(name: string): Promise<FunctionInfo[]> {
    const cached = this.functionCache.get(name)
    if (cached) return cached
    const rows = await this.run({ kind: 'service' }, (tx) =>
      tx.query<{
        returns_set: boolean
        ret_type: string
        ret_name: string
        arg_names: string[] | null
        arg_modes: string[] | null
        arg_types: string[] | null
      }>(
        `select p.proretset as returns_set, t.typtype::text as ret_type, p.prorettype::regtype::text as ret_name,
                p.proargnames as arg_names, p.proargmodes::text[] as arg_modes,
                (select array_agg(format_type(x, null) order by n)
                   from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality as u (x, n)) as arg_types
           from pg_proc p join pg_type t on t.oid = p.prorettype
          where p.pronamespace = 'public'::regnamespace and p.proname = $1`,
        [name],
      ),
    )
    const infos = rows.map<FunctionInfo>((row) => {
      const params: Record<string, string> = {}
      ;(row.arg_types ?? []).forEach((type, i) => {
        const mode = row.arg_modes?.[i] ?? 'i'
        const argName = row.arg_names?.[i]
        if (argName && (mode === 'i' || mode === 'b' || mode === 'v')) params[argName] = type
      })
      return {
        params,
        shape: {
          returnsSet: row.returns_set,
          isVoid: row.ret_name === 'void',
          composite: row.ret_type === 'c' || row.ret_name === 'record',
        },
      }
    })
    this.functionCache.set(name, infos)
    return infos
  }

  async close(): Promise<void> {
    if (this.closed) return
    await this.tail.catch(() => undefined)
    this.closed = true
    await this.pg.close()
  }

  /** Closes and erases persisted data. */
  async destroy(): Promise<void> {
    await this.close()
    if (this.persistent) await deleteIndexedDb(this.name)
  }
}
