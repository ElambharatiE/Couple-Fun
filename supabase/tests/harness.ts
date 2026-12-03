import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { STUBS_SQL } from '../../src/demo/stubs.sql.ts'

/**
 * Boots an in-process Postgres (PGlite) with minimal stand-ins for the Supabase-managed
 * schemas (auth, storage, realtime), then applies the real migrations. This lets us test
 * Row Level Security, RPCs and triggers without Docker.
 */
export async function createDatabase(): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(STUBS_SQL)
  const dir = join(process.cwd(), 'supabase', 'migrations')
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await db.exec(readFileSync(join(dir, file), 'utf8'))
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error })
    }
  }
  return db
}

export async function createUser(db: PGlite, username: string, displayName = username): Promise<string> {
  const res = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
    [`${username}@example.com`, JSON.stringify({ username, display_name: displayName })],
  )
  return res.rows[0].id
}

/** Runs `fn` as the given authenticated user (RLS applies). Pass null for anon. */
export async function asUser<T>(db: PGlite, userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('request.jwt.claim.sub', '${userId ?? ''}', false)`)
  await db.exec(`set role ${userId ? 'authenticated' : 'anon'}`)
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
    await db.exec(`select set_config('request.jwt.claim.sub', '', false)`)
  }
}

/** Creates two users and connects them as an active couple. */
export async function createConnectedCouple(db: PGlite, a = 'alice', b = 'bob') {
  const userA = await createUser(db, a)
  const userB = await createUser(db, b)
  const couple = await asUser(db, userA, async () => {
    const res = await db.query<{ id: string; code: string }>(`select * from public.create_couple('Asia/Kolkata')`)
    return res.rows[0]
  })
  const joined = await asUser(db, userB, async () => {
    const res = await db.query<{ join_couple: { status: string } }>(`select public.join_couple($1)`, [couple.code])
    return res.rows[0].join_couple
  })
  if (joined.status !== 'connected') throw new Error(`Could not connect couple: ${joined.status}`)
  return { userA, userB, coupleId: couple.id, code: couple.code }
}
