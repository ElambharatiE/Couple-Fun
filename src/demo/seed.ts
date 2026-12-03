import { createAuthUser } from './auth'
import type { DbRole, DemoDatabase } from './database'

export const DEMO_PASSWORD = 'demo-password'

export interface DemoSeedUser {
  id: string
  email: string
  username: string
  displayName: string
}

export const ALEX: DemoSeedUser = {
  id: '00000000-0000-4000-8000-0000000000a1',
  email: 'alex@demo.test',
  username: 'alex',
  displayName: 'Alex',
}

export const SAM: DemoSeedUser = {
  id: '00000000-0000-4000-8000-0000000000a2',
  email: 'sam@demo.test',
  username: 'sam',
  displayName: 'Sam',
}

/** Fixed so that two tabs, each with its own database, still agree on realtime topics. */
export const DEMO_COUPLE_ID = '00000000-0000-4000-8000-00000000c001'

const SEEDED_KEY = 'seeded'

export interface SeededPair {
  coupleId: string
  code: string
  a: DemoSeedUser
  b: DemoSeedUser
}

function asUser(user: DemoSeedUser): DbRole {
  return { kind: 'user', id: user.id }
}

export async function isSeeded(db: DemoDatabase): Promise<boolean> {
  const rows = await db.run({ kind: 'service' }, (tx) => tx.query(`select 1 from demo.meta where key = $1`, [SEEDED_KEY]))
  return rows.length > 0
}

async function markSeeded(db: DemoDatabase): Promise<void> {
  await db.run({ kind: 'service' }, (tx) =>
    tx.query(`insert into demo.meta (key, value) values ($1, '1') on conflict (key) do nothing`, [SEEDED_KEY]),
  )
}

/** Creates the two accounts, connects them as a couple and adds a little shared history. */
export async function seedConnectedPair(
  db: DemoDatabase,
  a: DemoSeedUser,
  b: DemoSeedUser,
  options: { coupleId?: string } = {},
): Promise<SeededPair> {
  for (const user of [a, b]) {
    await createAuthUser(db, {
      id: user.id,
      email: user.email,
      password: DEMO_PASSWORD,
      metadata: { username: user.username, display_name: user.displayName },
    })
    await db.run(asUser(user), (tx) => tx.query(`update public.profiles set onboarding_completed_at = now() where id = auth.uid()`), { write: true })
  }

  if (options.coupleId) {
    await db.run({ kind: 'service' }, (tx) => tx.exec(`alter table public.couples alter column id set default '${options.coupleId}'::uuid`))
  }
  let couple: { id: string; code: string }
  try {
    const created = await db.run(asUser(a), (tx) => tx.query<{ id: string; code: string }>(`select id, code from public.create_couple('UTC')`), { write: true })
    couple = created[0]
  } finally {
    if (options.coupleId) {
      await db.run({ kind: 'service' }, (tx) => tx.exec(`alter table public.couples alter column id set default gen_random_uuid()`))
    }
  }
  const joined = await db.run(asUser(b), (tx) => tx.query<{ status: string }>(`select (public.join_couple($1))->>'status' as status`, [couple.code]), { write: true })
  if (joined[0]?.status !== 'connected') throw new Error(`Could not connect the demo couple: ${joined[0]?.status}`)

  await db.run(
    asUser(a),
    (tx) =>
      tx.query(`select public.update_couple_details(jsonb_build_object(
        'nickname', $3::text, 'anniversary_date', ($1::date)::text, 'relationship_start_date', ($2::date)::text, 'complete_setup', true))`, [
        `${new Date().getUTCFullYear()}-02-14`,
        `${new Date().getUTCFullYear() - 1}-02-14`,
        `${a.displayName} & ${b.displayName}`,
      ]),
    { write: true },
  )

  const lines: [DemoSeedUser, string][] = [
    [a, 'Good morning, you. Coffee is on me today ☕'],
    [b, 'Best way to wake up. Dinner tonight?'],
    [a, 'Yes! I will book that little place by the river 💛'],
    [b, 'Perfect. Counting the hours.'],
  ]
  for (const [sender, body] of lines) {
    await db.run(
      asUser(sender),
      (tx) => tx.query(`insert into public.messages (couple_id, sender_id, kind, body) values ($1, auth.uid(), 'text', $2)`, [couple.id, body]),
      { write: true },
    )
  }

  const today = new Date()
  const iso = (offsetDays: number) => new Date(today.getTime() + offsetDays * 86_400_000).toISOString().slice(0, 10)
  await db.run(
    asUser(a),
    async (tx) => {
      await tx.query(
        `insert into public.memories (couple_id, created_by, title, memory_date, description, kind, location)
         values ($1, auth.uid(), 'Our first trip', $2, 'A weekend by the sea where we stayed up talking until sunrise.', 'trip', 'Goa')`,
        [couple.id, iso(-120)],
      )
      await tx.query(
        `insert into public.calendar_events (couple_id, created_by, title, event_date, kind, description)
         values ($1, auth.uid(), 'Dinner by the river', $2, 'special', 'Table for two at 8 pm')`,
        [couple.id, iso(3)],
      )
    },
    { write: true },
  )

  // Best effort: a shared daily challenge adds streak/points data but is not essential.
  try {
    const daily = await db.run(asUser(a), (tx) => tx.query<{ id: string }>(`select id from public.get_or_create_daily_challenge()`), { write: true })
    if (daily[0]) {
      for (const user of [a, b]) {
        await db.run(asUser(user), (tx) => tx.query(`select public.complete_daily_challenge($1, 'Done together')`, [daily[0].id]), { write: true })
      }
    }
  } catch (error) {
    console.warn('[demo] Skipped seeding the daily challenge', error)
  }

  return { coupleId: couple.id, code: couple.code, a, b }
}

/** First-run content: Alex and Sam, connected. Does nothing when already seeded. */
export async function seedIfEmpty(db: DemoDatabase): Promise<boolean> {
  if (await isSeeded(db)) return false
  await seedConnectedPair(db, ALEX, SAM, { coupleId: DEMO_COUPLE_ID })
  await markSeeded(db)
  return true
}

const NAMES = ['Maya', 'Noah', 'Riya', 'Leo', 'Zoe', 'Kai', 'Ivy', 'Omar', 'Nina', 'Theo']

function randomUser(): DemoSeedUser {
  const name = NAMES[Math.floor(Math.random() * NAMES.length)]
  const suffix = crypto.randomUUID().slice(0, 4)
  const username = `${name.toLowerCase()}_${suffix}`
  return { id: crypto.randomUUID(), email: `${username}@demo.test`, username, displayName: name }
}

/** "Seed two connected users" tool: two fresh accounts (random names) with the same history as Alex and Sam. */
export async function seedRandomPair(db: DemoDatabase): Promise<SeededPair> {
  return seedConnectedPair(db, randomUser(), randomUser())
}
