import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, describe, expect, it } from 'vitest'
import { asUser, createConnectedCouple, createDatabase, createUser } from './harness'

let db: PGlite
let a: Awaited<ReturnType<typeof createConnectedCouple>>
let outsider1: string
let outsider2: string

const q = <T = Record<string, unknown>>(userId: string | null, sql: string, params: unknown[] = []) =>
  asUser(db, userId, async () => (await db.query<T>(sql, params)).rows)

const fails = async (userId: string | null, sql: string, params: unknown[] = []) => {
  try {
    await q(userId, sql, params)
  } catch (error) {
    return (error as Error).message
  }
  return null
}

beforeAll(async () => {
  db = await createDatabase()
  a = await createConnectedCouple(db, 'alice', 'bob')
  outsider1 = await createUser(db, 'carol')
  outsider2 = await createUser(db, 'dave')
}, 60_000)

describe('couple connection', () => {
  it('creates a unique TL- code and activates the couple when the partner joins', async () => {
    const [couple] = await q<{ status: string; code: string }>(a.userA, 'select status, code from public.couples')
    expect(couple.status).toBe('active')
    expect(couple.code).toMatch(/^TL-[A-HJ-NP-Z2-9]{6}$/)
    const members = await q(a.userA, 'select user_id from public.couple_members')
    expect(members).toHaveLength(2)
  })

  it('rejects invalid, reused and own codes without raising', async () => {
    const [bad] = await q<{ join_couple: { status: string } }>(outsider1, `select public.join_couple('TL-AAAAAA')`)
    expect(bad.join_couple.status).toBe('invalid_code')
    const [used] = await q<{ join_couple: { status: string } }>(outsider1, `select public.join_couple($1)`, [a.code])
    expect(used.join_couple.status).toBe('invalid_code')

    const [own] = await q<{ code: string }>(outsider2, `select * from public.create_couple('UTC')`)
    const [self] = await q<{ join_couple: { status: string } }>(outsider2, `select public.join_couple($1)`, [own.code])
    expect(self.join_couple.status).toBe('own_code')
  })

  it('rate-limits code guessing and keeps the counter (no rollback)', async () => {
    const user = await createUser(db, 'guesser')
    const statuses: string[] = []
    for (let i = 0; i < 12; i++) {
      const [row] = await q<{ join_couple: { status: string } }>(user, `select public.join_couple('TL-BBBBBB')`)
      statuses.push(row.join_couple.status)
    }
    expect(statuses.slice(0, 10).every((s) => s === 'invalid_code')).toBe(true)
    expect(statuses.slice(10)).toEqual(['rate_limited', 'rate_limited'])
  })

  it('moves a joiner out of their own pending couple', async () => {
    const x = await createUser(db, 'xavier')
    const y = await createUser(db, 'yara')
    await q(x, `select public.create_couple('UTC')`)
    const [target] = await q<{ code: string }>(y, `select * from public.create_couple('UTC')`)
    const [res] = await q<{ join_couple: { status: string } }>(x, `select public.join_couple($1)`, [target.code])
    expect(res.join_couple.status).toBe('connected')
    const mine = await q(x, 'select id from public.couples')
    expect(mine).toHaveLength(1)
  })

  it('does not allow a third person to join an active couple', async () => {
    const [row] = await q<{ join_couple: { status: string } }>(outsider1, `select public.join_couple($1)`, [a.code])
    expect(row.join_couple.status).toBe('invalid_code')
  })

  it('seeds the default reward shop', async () => {
    const rewards = await q<{ name: string; points_required: number }>(
      a.userA, 'select name, points_required from public.rewards order by points_required')
    expect(rewards.map((r) => r.points_required)).toEqual([10, 25, 50, 75, 100])
  })
})

describe('row level security isolation', () => {
  it('hides couple data from users outside the couple', async () => {
    await q(a.userA, `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'secret hello')`,
      [a.coupleId, a.userA])
    expect(await q(outsider1, 'select * from public.messages')).toHaveLength(0)
    expect(await q(outsider1, 'select * from public.couples where id = $1', [a.coupleId])).toHaveLength(0)
    expect(await q(outsider1, 'select * from public.rewards')).toHaveLength(0)
    expect(await q(null, 'select 1 as x')).toHaveLength(1)
    expect(await fails(null, 'select * from public.messages')).toMatch(/permission denied/)
  })

  it('blocks inserting into another couple or impersonating a sender', async () => {
    expect(await fails(outsider1, `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'hi')`,
      [a.coupleId, outsider1])).toMatch(/row-level security/)
    expect(await fails(a.userA, `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'hi')`,
      [a.coupleId, a.userB])).toMatch(/row-level security/)
  })

  it('only lets users read their own and their partner\'s profile', async () => {
    const visible = await q<{ username: string }>(a.userA, 'select username from public.profiles order by username')
    expect(visible.map((p) => p.username)).toEqual(['alice', 'bob'])
    expect(await q(outsider1, 'select * from public.profiles')).toHaveLength(1)
  })

  it('protects sensitive profile fields unless the owner opts in', async () => {
    await q(a.userB, `insert into public.profile_private (user_id, phone, date_of_birth) values ($1, '+15551234567', '1995-05-05')`, [a.userB])
    expect(await q(a.userA, 'select * from public.profile_private where user_id = $1', [a.userB])).toHaveLength(0)
    await q(a.userB, `update public.profiles set profile_visibility = 'partner_full' where id = $1`, [a.userB])
    expect(await q(a.userA, 'select * from public.profile_private where user_id = $1', [a.userB])).toHaveLength(1)
  })

  it('rejects under-age or implausible birth dates', async () => {
    const msg = await fails(a.userA, `insert into public.profile_private (user_id, date_of_birth) values ($1, current_date)`, [a.userA])
    expect(msg).toMatch(/invalid_date_of_birth/)
  })

  it('prevents clients from writing points, redemptions or couple rows directly', async () => {
    expect(await fails(a.userA, `update public.love_points set balance = 9999`)).toMatch(/permission denied/)
    expect(await fails(a.userA, `insert into public.point_transactions (couple_id, amount, reason, idempotency_key) values ($1, 100, 'game', 'x')`, [a.coupleId])).toMatch(/permission denied/)
    expect(await fails(a.userA, `update public.couples set status = 'pending'`)).toMatch(/permission denied/)
    expect(await fails(a.userA, `insert into public.reward_redemptions (couple_id, reward_name, points_cost, requested_by) values ($1, 'x', 1, $2)`, [a.coupleId, a.userA])).toMatch(/permission denied/)
    expect(await fails(a.userA, `select * from public.rate_limits`)).toMatch(/permission denied/)
  })

  it('does not expose internal functions to clients', async () => {
    expect(await fails(a.userA, `select public.award_points($1, 1000, 'game', null, null, null, 'cheat')`, [a.coupleId])).toMatch(/permission denied/)
    expect(await fails(a.userA, `select public.check_rate_limit($1, 'x', 1, 1)`, [a.userA])).toMatch(/permission denied/)
  })

  it('stops cross-couple references (media from another couple)', async () => {
    const other = await createConnectedCouple(db, 'erin', 'frank')
    const [media] = await q<{ id: string }>(other.userA,
      `insert into public.media (couple_id, uploader_id, path, mime_type, size_bytes, kind)
       values ($1, $2, $3, 'image/png', 100, 'image') returning id`,
      [other.coupleId, other.userA, `${other.coupleId}/${other.userA}/x.png`])
    const msg = await fails(a.userA,
      `insert into public.messages (couple_id, sender_id, kind, body, media_id) values ($1, $2, 'image', null, $3)`,
      [a.coupleId, a.userA, media.id])
    expect(msg).toMatch(/cross_couple_reference|violates/)
  })
})

describe('chat', () => {
  it('lets only the author edit/delete, and soft-deletes content', async () => {
    const [msg] = await q<{ id: string }>(a.userA,
      `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'typo') returning id`, [a.coupleId, a.userA])
    expect(await q(a.userB, `update public.messages set body = 'hacked' where id = $1 returning id`, [msg.id])).toHaveLength(0)
    await q(a.userA, `update public.messages set body = 'fixed' where id = $1`, [msg.id])
    const [edited] = await q<{ body: string; edited_at: string | null }>(a.userB, 'select body, edited_at from public.messages where id = $1', [msg.id])
    expect(edited.body).toBe('fixed')
    expect(edited.edited_at).not.toBeNull()
    await q(a.userA, `update public.messages set deleted_at = now() where id = $1`, [msg.id])
    const [deleted] = await q<{ body: string | null }>(a.userB, 'select body from public.messages where id = $1', [msg.id])
    expect(deleted.body).toBeNull()
  })

  it('marks partner messages read via RPC but not your own', async () => {
    const [msg] = await q<{ id: string }>(a.userA,
      `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'read me') returning id`, [a.coupleId, a.userA])
    await q(a.userA, 'select public.mark_messages_read()')
    expect((await q<{ read_at: string | null }>(a.userA, 'select read_at from public.messages where id = $1', [msg.id]))[0].read_at).toBeNull()
    await q(a.userB, 'select public.mark_messages_read()')
    expect((await q<{ read_at: string | null }>(a.userA, 'select read_at from public.messages where id = $1', [msg.id]))[0].read_at).not.toBeNull()
    expect(await fails(a.userA, `update public.messages set read_at = now() where id = $1`, [msg.id])).toMatch(/permission denied/)
  })

  it('respects the reader\'s read-receipt preference', async () => {
    await q(a.userB, `update public.profiles set read_receipts = false where id = $1`, [a.userB])
    const [msg] = await q<{ id: string }>(a.userA,
      `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'private read') returning id`, [a.coupleId, a.userA])
    await q(a.userB, 'select public.mark_messages_read()')
    expect((await q<{ read_at: string | null }>(a.userA, 'select read_at from public.messages where id = $1', [msg.id]))[0].read_at).toBeNull()
    await q(a.userB, `update public.profiles set read_receipts = true where id = $1`, [a.userB])
  })

  it('blocks messages after a block', async () => {
    await q(a.userB, `insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [a.userB, a.userA])
    expect(await fails(a.userA, `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'hello?')`, [a.coupleId, a.userA])).toMatch(/blocked/)
    await q(a.userB, `delete from public.user_blocks where blocker_id = $1`, [a.userB])
  })
})

describe('love points, challenges and rewards', () => {
  const balance = async () => (await q<{ balance: number }>(a.userA, 'select balance from public.love_points'))[0].balance

  it('awards points only when BOTH partners complete the daily challenge', async () => {
    const [daily] = await q<{ id: string }>(a.userA, 'select * from public.get_or_create_daily_challenge()')
    const [same] = await q<{ id: string }>(a.userB, 'select * from public.get_or_create_daily_challenge()')
    expect(same.id).toBe(daily.id)
    const before = await balance()
    await q(a.userA, 'select public.complete_daily_challenge($1, $2)', [daily.id, 'I love your laugh'])
    expect(await balance()).toBe(before)
    const [done] = await q<{ complete_daily_challenge: { both_completed: boolean; points_awarded: number } }>(
      a.userB, 'select public.complete_daily_challenge($1, null)', [daily.id])
    expect(done.complete_daily_challenge.both_completed).toBe(true)
    const gained = (await balance()) - before
    expect([10, 25]).toContain(gained)
    // idempotent
    await q(a.userB, 'select public.complete_daily_challenge($1, null)', [daily.id])
    expect((await balance()) - before).toBe(gained)
  })

  it('starts a streak, forgives a missed day and resets after a longer gap', async () => {
    const summary = (await q<{ streak_summary: { current: number; active_today: boolean } }>(a.userA, 'select public.streak_summary()'))[0].streak_summary
    expect(summary.current).toBeGreaterThanOrEqual(1)
    expect(summary.active_today).toBe(true)
    await db.exec(`update public.love_streaks set current_streak = 5, longest_streak = 5, last_activity_date = (now() at time zone 'Asia/Kolkata')::date - 2`)
    await db.exec(`delete from public.couple_activity`)
    await q(a.userA, `insert into public.memories (couple_id, created_by, title, memory_date) values ($1, $2, 'Gap of two days', current_date)`, [a.coupleId, a.userA])
    expect((await q<{ current_streak: number }>(a.userA, 'select current_streak from public.love_streaks'))[0].current_streak).toBe(6)
    await db.exec(`update public.love_streaks set current_streak = 6, last_activity_date = (now() at time zone 'Asia/Kolkata')::date - 5`)
    await db.exec(`delete from public.couple_activity`)
    await q(a.userA, `insert into public.memories (couple_id, created_by, title, memory_date) values ($1, $2, 'After a long gap', current_date)`, [a.coupleId, a.userA])
    expect((await q<{ current_streak: number }>(a.userA, 'select current_streak from public.love_streaks'))[0].current_streak).toBe(1)
  })

  it('creates memory points once per memory and caps daily farming', async () => {
    await db.exec(`delete from public.point_transactions where reason = 'memory'`)
    const before = await balance()
    for (let i = 0; i < 5; i++) {
      await q(a.userA, `insert into public.memories (couple_id, created_by, title, memory_date) values ($1, $2, $3, current_date)`, [a.coupleId, a.userA, `Memory ${i}`])
    }
    expect((await balance()) - before).toBe(30)
  })

  it('requires enough points, a partner response, and deducts exactly once on accept', async () => {
    await db.exec(`update public.love_points set balance = 5`)
    const [reward] = await q<{ id: string }>(a.userA, `select id from public.rewards where points_required = 10`)
    expect(await fails(a.userA, 'select public.request_reward($1)', [reward.id])).toMatch(/insufficient_points/)

    await db.exec(`update public.love_points set balance = 60, lifetime_earned = 60`)
    const [redemption] = await q<{ id: string; status: string }>(a.userA, 'select * from public.request_reward($1)', [reward.id])
    expect(redemption.status).toBe('requested')
    expect(await balance()).toBe(60)
    expect(await fails(a.userA, 'select public.respond_redemption($1, $2)', [redemption.id, 'accept'])).toMatch(/cannot_respond_to_own_request/)
    expect(await fails(outsider1, 'select public.respond_redemption($1, $2)', [redemption.id, 'accept'])).toMatch(/not_connected/)

    await q(a.userB, 'select public.respond_redemption($1, $2)', [redemption.id, 'accept'])
    expect(await balance()).toBe(50)
    expect(await fails(a.userB, 'select public.respond_redemption($1, $2)', [redemption.id, 'accept'])).toMatch(/already_responded/)
    expect(await balance()).toBe(50)
    expect(await fails(a.userA, 'select public.complete_redemption($1)', [redemption.id])).toMatch(/only_partner_can_complete/)
    const [completed] = await q<{ status: string }>(a.userB, 'select * from public.complete_redemption($1)', [redemption.id])
    expect(completed.status).toBe('completed')
    const txns = await q(a.userA, `select * from public.point_transactions where reason = 'reward_redemption'`)
    expect(txns).toHaveLength(1)
  })

  it('does not deduct points when a request is declined or when balance dropped meanwhile', async () => {
    await db.exec(`update public.love_points set balance = 30`)
    const [reward] = await q<{ id: string }>(a.userA, `select id from public.rewards where points_required = 25`)
    const [r1] = await q<{ id: string }>(a.userA, 'select * from public.request_reward($1)', [reward.id])
    await q(a.userB, 'select public.respond_redemption($1, $2)', [r1.id, 'decline'])
    expect(await balance()).toBe(30)

    const [r2] = await q<{ id: string }>(a.userB, 'select * from public.request_reward($1)', [reward.id])
    await db.exec(`update public.love_points set balance = 10`)
    expect(await fails(a.userA, 'select public.respond_redemption($1, $2)', [r2.id, 'accept'])).toMatch(/insufficient_points/)
    expect(await balance()).toBe(10)
  })

  it('unlocks achievements and levels up from participation', async () => {
    const achievements = await q<{ achievement_slug: string }>(a.userA, 'select achievement_slug from public.couple_achievements')
    expect(achievements.map((x) => x.achievement_slug)).toEqual(expect.arrayContaining(['first_connection', 'first_memory', 'generous_partner']))
    await db.exec(`update public.love_points set lifetime_earned = 690`)
    await q(a.userA, `insert into public.memories (couple_id, created_by, title, memory_date) values ($1, $2, 'Level up', current_date)`, [a.coupleId, a.userA])
    const [lp] = await q<{ level: number }>(a.userA, 'select level from public.love_points')
    expect(lp.level).toBeGreaterThanOrEqual(1)
  })
})

describe('games', () => {
  it('hides the answerer\'s answer until the guesser has guessed, and awards points on completion', async () => {
    await db.exec(`update public.love_points set balance = 0`)
    const [session] = await q<{ id: string; total_rounds: number; question_ids: string[] }>(
      a.userA, `select * from public.start_game_session('guess-my-answer')`)
    const answer = (round: number) => q(round % 2 === 0 ? a.userA : a.userB, `
      select public.submit_game_answer($1, $2, 'answer', (select options ->> 0 from public.game_questions where id = $3))`,
    [session.id, round, session.question_ids[round]])
    const guess = (round: number, ok: boolean) => q(round % 2 === 0 ? a.userB : a.userA, `
      select public.submit_game_answer($1, $2, 'guess', (select options ->> $4::int from public.game_questions where id = $3))`,
    [session.id, round, session.question_ids[round], ok ? 0 : 1])

    await answer(0)
    expect(await q(a.userB, 'select * from public.game_answers where session_id = $1', [session.id])).toHaveLength(0)
    expect(await fails(a.userA, `select public.submit_game_answer($1, 0, 'guess', (select options ->> 0 from public.game_questions where id = $2))`, [session.id, session.question_ids[0]])).toMatch(/not_your_turn/)
    expect(await fails(a.userB, 'select public.complete_game_session($1)', [session.id])).toMatch(/game_not_finished/)
    await guess(0, true)
    expect(await q(a.userB, 'select * from public.game_answers where session_id = $1', [session.id])).toHaveLength(2)

    for (let round = 1; round < session.total_rounds; round++) {
      await answer(round)
      await guess(round, round % 2 === 0)
    }
    const [done] = await q<{ status: string; correct_count: number; points_awarded: number }>(
      a.userB, 'select * from public.complete_game_session($1)', [session.id])
    expect(done.status).toBe('completed')
    expect(done.points_awarded).toBeGreaterThanOrEqual(10)
    const [again] = await q<{ points_awarded: number }>(a.userA, 'select * from public.complete_game_session($1)', [session.id])
    expect(again.points_awarded).toBe(done.points_awarded)
    expect((await q<{ balance: number }>(a.userA, 'select balance from public.love_points'))[0].balance).toBe(done.points_awarded)
  })

  it('lets outsiders neither start nor read games of a couple', async () => {
    expect(await fails(outsider1, `select public.start_game_session('this-or-that')`)).toMatch(/not_connected/)
    expect(await q(outsider1, 'select * from public.game_sessions')).toHaveLength(0)
  })

  it('validates options in choice games', async () => {
    const [session] = await q<{ id: string }>(a.userA, `select * from public.start_game_session('this-or-that')`)
    expect(await fails(a.userA, `select public.submit_game_answer($1, 0, 'choice', 'Not an option')`, [session.id])).toMatch(/invalid_option/)
  })
})

describe('wishlist surprise protection', () => {
  it('hides claims from the owner and private items from the partner', async () => {
    const [item] = await q<{ id: string }>(a.userA,
      `insert into public.wishlist_items (couple_id, owner_id, name) values ($1, $2, 'Camera') returning id`, [a.coupleId, a.userA])
    await q(a.userA, `insert into public.wishlist_items (couple_id, owner_id, name, visibility) values ($1, $2, 'Secret thing', 'private')`, [a.coupleId, a.userA])
    expect((await q<{ name: string }>(a.userB, 'select name from public.wishlist_items')).map((i) => i.name)).toEqual(['Camera'])

    expect(await fails(a.userA, `insert into public.wishlist_item_claims (item_id, couple_id, claimed_by) values ($1, $2, $3)`, [item.id, a.coupleId, a.userA])).toMatch(/row-level security/)
    await q(a.userB, `insert into public.wishlist_item_claims (item_id, couple_id, claimed_by, status) values ($1, $2, $3, 'purchased')`, [item.id, a.coupleId, a.userB])
    expect(await q(a.userA, 'select * from public.wishlist_item_claims')).toHaveLength(0)
    expect(await q(a.userB, 'select * from public.wishlist_item_claims')).toHaveLength(1)

    await q(a.userA, 'select public.update_couple_details($1::jsonb)', [JSON.stringify({ surprise_gifts: false })])
    expect(await q(a.userA, 'select * from public.wishlist_item_claims')).toHaveLength(1)
    await q(a.userA, 'select public.update_couple_details($1::jsonb)', [JSON.stringify({ surprise_gifts: true })])
  })
})

describe('journal privacy', () => {
  it('shows private entries only to their author', async () => {
    await q(a.userA, `insert into public.journal_entries (couple_id, author_id, body, visibility) values ($1, $2, 'dear diary', 'private')`, [a.coupleId, a.userA])
    await q(a.userA, `insert into public.journal_entries (couple_id, author_id, body) values ($1, $2, 'shared note')`, [a.coupleId, a.userA])
    expect(await q(a.userA, 'select * from public.journal_entries')).toHaveLength(2)
    expect((await q<{ body: string }>(a.userB, 'select body from public.journal_entries')).map((e) => e.body)).toEqual(['shared note'])
  })
})

describe('couple details and calendar', () => {
  it('validates photo paths and mirrors dates into calendar events', async () => {
    expect(await fails(a.userA, 'select public.update_couple_details($1::jsonb)', [JSON.stringify({ photo_path: `${outsider1}/x.png` })])).toMatch(/invalid_photo_path/)
    await q(a.userA, 'select public.update_couple_details($1::jsonb)', [JSON.stringify({
      nickname: 'A & B', relationship_start_date: '2023-01-05', anniversary_date: '2023-02-14', complete_setup: true })])
    const events = await q<{ system_key: string }>(a.userB, 'select system_key from public.calendar_events order by system_key')
    expect(events.map((e) => e.system_key)).toEqual(['anniversary', 'relationship_start'])
    const [couple] = await q<{ nickname: string; setup_completed_at: string }>(a.userB, 'select nickname, setup_completed_at from public.couples')
    expect(couple.nickname).toBe('A & B')
    expect(couple.setup_completed_at).not.toBeNull()
  })

  it('creates notifications respecting preferences', async () => {
    await q(a.userB, `update public.profiles set notification_prefs = '{"new_message": false}'::jsonb where id = $1`, [a.userB])
    await db.exec(`delete from public.notifications where user_id = '${a.userB}'`)
    await q(a.userA, `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'ping')`, [a.coupleId, a.userA])
    expect(await q(a.userB, `select * from public.notifications where type = 'new_message'`)).toHaveLength(0)
    await q(a.userB, `update public.profiles set notification_prefs = '{}'::jsonb where id = $1`, [a.userB])
    await q(a.userA, `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'ping again')`, [a.coupleId, a.userA])
    expect(await q(a.userB, `select * from public.notifications where type = 'new_message'`)).toHaveLength(1)
    expect(await q(a.userA, `select * from public.notifications where user_id = $1`, [a.userB])).toHaveLength(0)
  })
})

describe('AI love mediator workflow', () => {
  it('keeps statements private until both submit, then supports voting and agreement points', async () => {
    const [session] = await q<{ id: string }>(a.userA, `select * from public.create_mediator_session('Weekend plans')`)
    await q(a.userA, `select public.submit_mediator_statement($1, 'I felt ignored', 'Sad', null)`, [session.id])
    expect(await q(a.userB, 'select * from public.ai_session_statements')).toHaveLength(0)
    const [both] = await q<{ submit_mediator_statement: { both_submitted: boolean } }>(
      a.userB, `select public.submit_mediator_statement($1, 'I was tired', 'Overwhelmed', 'Rest')`, [session.id])
    expect(both.submit_mediator_statement.both_submitted).toBe(true)
    expect(await q(a.userA, 'select * from public.ai_session_statements')).toHaveLength(2)

    expect(await fails(a.userA, 'update public.ai_sessions set status = $1', ['agreed'])).toMatch(/permission denied/)
    expect(await fails(a.userA, `select public.vote_ai_solution($1, 's1')`, [session.id])).toMatch(/session_not_votable/)

    // Simulates the ai-mediator Edge Function (service role) writing the summary.
    await db.exec(`update public.ai_sessions set status = 'summarized', summary = '{"overview":"x"}'::jsonb,
      solutions = '[{"id":"s1","title":"Plan ahead","description":"d"},{"id":"s2","title":"Check in","description":"d"}]'::jsonb
      where id = '${session.id}'`)
    const before = (await q<{ balance: number }>(a.userA, 'select balance from public.love_points'))[0].balance
    await q(a.userA, `select public.vote_ai_solution($1, 's1')`, [session.id])
    const [mismatch] = await q<{ vote_ai_solution: { agreed: boolean; mismatch: boolean } }>(a.userB, `select public.vote_ai_solution($1, 's2')`, [session.id])
    expect(mismatch.vote_ai_solution).toEqual({ agreed: false, mismatch: true })
    expect(await fails(a.userB, `select public.vote_ai_solution($1, 'nope')`, [session.id])).toMatch(/unknown_solution/)
    const [agreed] = await q<{ vote_ai_solution: { agreed: boolean } }>(a.userB, `select public.vote_ai_solution($1, 's1')`, [session.id])
    expect(agreed.vote_ai_solution.agreed).toBe(true)
    expect((await q<{ balance: number }>(a.userA, 'select balance from public.love_points'))[0].balance - before).toBe(25)
    expect(await q(a.userA, 'select * from public.ai_agreements')).toHaveLength(1)
  })
})

describe('storage policies', () => {
  it('scopes couple media objects to couple members and the uploader folder', async () => {
    const ok = `${a.coupleId}/${a.userA}/photo.png`
    await q(a.userA, `insert into storage.objects (bucket_id, name, owner) values ('couple-media', $1, $2)`, [ok, a.userA])
    expect(await q(a.userB, `select name from storage.objects where bucket_id = 'couple-media'`)).toHaveLength(1)
    expect(await q(outsider1, `select name from storage.objects where bucket_id = 'couple-media'`)).toHaveLength(0)
    expect(await fails(a.userA, `insert into storage.objects (bucket_id, name) values ('couple-media', $1)`, [`${a.coupleId}/${a.userB}/x.png`])).toMatch(/row-level security/)
    expect(await fails(outsider1, `insert into storage.objects (bucket_id, name) values ('couple-media', $1)`, [`${a.coupleId}/${outsider1}/x.png`])).toMatch(/row-level security/)
    expect(await q(a.userB, `delete from storage.objects where name = $1 returning name`, [ok])).toHaveLength(0)
  })

  it('shares avatars only with the partner', async () => {
    await q(a.userA, `insert into storage.objects (bucket_id, name, owner) values ('avatars', $1, $2)`, [`${a.userA}/avatar.png`, a.userA])
    expect(await q(a.userB, `select * from storage.objects where bucket_id = 'avatars'`)).toHaveLength(1)
    expect(await q(outsider1, `select * from storage.objects where bucket_id = 'avatars'`)).toHaveLength(0)
  })

  it('restricts realtime channels to couple members', async () => {
    await db.exec(`select set_config('realtime.topic', 'couple:${a.coupleId}', false)`)
    await q(a.userA, `insert into realtime.messages (topic, extension) values ('x', 'broadcast')`)
    expect(await fails(outsider1, `insert into realtime.messages (topic, extension) values ('x', 'broadcast')`)).toMatch(/row-level security/)
  })
})

describe('hardening', () => {
  it('shows prompt-game answers to the partner immediately', async () => {
    const [session] = await q<{ id: string; question_ids: string[] }>(a.userA, `select * from public.start_game_session('truth-or-dare')`)
    await q(a.userA, `select public.submit_game_answer($1, 0, 'answer', 'my honest answer')`, [session.id])
    expect(await q(a.userB, 'select * from public.game_answers where session_id = $1', [session.id])).toHaveLength(1)
  })

  it('does not let clients forge read receipts, call history or system events', async () => {
    expect(await fails(a.userA, `insert into public.messages (couple_id, sender_id, body, read_at) values ($1, $2, 'hi', now())`, [a.coupleId, a.userA])).toMatch(/permission denied/)
    const [call] = await q<{ id: string }>(a.userA, `insert into public.call_sessions (couple_id, kind, initiated_by) values ($1, 'audio', $2) returning id`, [a.coupleId, a.userA])
    expect(await fails(a.userB, `update public.call_sessions set initiated_by = $2 where id = $1`, [call.id, a.userB])).toMatch(/permission denied/)
    await q(a.userA, `select public.update_couple_details('{"anniversary_date":"2020-02-01"}'::jsonb)`)
    const updated = await q(a.userA, `update public.calendar_events set title = 'x' where system_key is not null returning id`)
    expect(updated).toHaveLength(0)
  })

  it('frees the remaining partner when an account is deleted', async () => {
    const pair = await createConnectedCouple(db, 'kate', 'liam')
    await db.exec(`delete from auth.users where id = '${pair.userA}'`)
    const [fresh] = await q<{ id: string; status: string }>(pair.userB, `select * from public.create_couple('UTC')`)
    expect(fresh.status).toBe('pending')
    expect(fresh.id).not.toBe(pair.coupleId)
  })
})

describe('disconnect and account removal', () => {
  it('requires typed confirmation, freezes data access and notifies the partner', async () => {
    const pair = await createConnectedCouple(db, 'gina', 'hank')
    expect(await fails(pair.userA, `select public.disconnect_couple('yes')`)).toMatch(/confirmation_required/)
    await q(pair.userA, `select public.disconnect_couple('DISCONNECT')`)
    expect(await q(pair.userB, 'select * from public.messages')).toHaveLength(0)
    expect(await fails(pair.userB, `insert into public.messages (couple_id, sender_id, body) values ($1, $2, 'hi')`, [pair.coupleId, pair.userB])).toMatch(/row-level security/)
    expect(await q(pair.userB, `select * from public.notifications where title like 'Your partner disconnected'`)).toHaveLength(1)
    const [fresh] = await q<{ id: string }>(pair.userB, `select * from public.create_couple('UTC')`)
    expect(fresh.id).not.toBe(pair.coupleId)
  })

  it('disconnects the couple when a member\'s account is deleted', async () => {
    const pair = await createConnectedCouple(db, 'ivan', 'jade')
    await db.exec(`delete from auth.users where id = '${pair.userA}'`)
    const [couple] = await db.query<{ status: string }>(`select status from public.couples where id = '${pair.coupleId}'`).then((r) => r.rows)
    expect(couple.status).toBe('disconnected')
    expect(await q(pair.userB, 'select * from public.messages')).toHaveLength(0)
  })
})
