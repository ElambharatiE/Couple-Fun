// @vitest-environment node
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DemoBackend } from './backend'
import { DemoUnsupportedError } from './errors'
import { ALEX, DEMO_COUPLE_ID, DEMO_PASSWORD, SAM, seedIfEmpty } from './seed'

const backend = new DemoBackend({ persist: false, seed: false, bridge: false, reload: false })
const supabase = backend.client as unknown as SupabaseClient

type Row = Record<string, unknown>

async function signUp(username: string): Promise<string> {
  const { data, error } = await supabase.auth.signUp({
    email: `${username}@test.dev`,
    password: 'secret-pass',
    options: { data: { username, display_name: username } },
  })
  if (error || !data.user) throw new Error(`sign up failed: ${error?.message}`)
  return data.user.id
}

async function signIn(email: string, password = 'secret-pass'): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`sign in failed: ${error.message}`)
}

function status(channel: RealtimeChannel): Promise<string> {
  return new Promise((resolve) => {
    channel.subscribe((s) => resolve(String(s)))
  })
}

beforeAll(async () => {
  await backend.db()
})

afterAll(async () => {
  backend.hub.dispose()
  await (await backend.db()).close()
})

describe('seed data', () => {
  it('creates Alex and Sam as a connected couple with history, only once', async () => {
    const db = await backend.db()
    expect(await seedIfEmpty(db)).toBe(true)
    expect(await seedIfEmpty(db)).toBe(false)

    await signIn(ALEX.email, DEMO_PASSWORD)
    const messages = await supabase.from('messages').select('body').order('created_at')
    expect(messages.error).toBeNull()
    expect(messages.data).toHaveLength(4)
    const memories = await supabase.from('memories').select('title')
    expect(memories.data).toEqual([{ title: 'Our first trip' }])
    const points = await supabase.from('love_points').select('balance').single()
    expect(Number((points.data as Row).balance)).toBeGreaterThanOrEqual(10)

    await signIn(SAM.email, DEMO_PASSWORD)
    const sam = await supabase.from('messages').select('id', { count: 'exact', head: true })
    expect(sam.count).toBe(4)
    expect((await supabase.from('couples').select('id').single()).data).toEqual({ id: DEMO_COUPLE_ID })
  })

  it('"seed two connected users" creates a fresh connected pair that can sign in', async () => {
    const pair = await backend.seedPair()
    await signIn(pair.a.email, DEMO_PASSWORD)
    const couple = await supabase.from('couples').select('id, status').single()
    expect(couple.data).toEqual({ id: pair.coupleId, status: 'active' })
    expect(pair.coupleId).not.toBe(DEMO_COUPLE_ID)
  })
})

describe('auth', () => {
  it('rejects duplicate sign-ups and wrong passwords with GoTrue-like errors', async () => {
    await signUp('dupe')
    const again = await supabase.auth.signUp({ email: 'dupe@test.dev', password: 'secret-pass' })
    expect(again.error?.message).toBe('User already registered')
    const wrong = await supabase.auth.signInWithPassword({ email: 'dupe@test.dev', password: 'nope-nope' })
    expect(wrong.error?.message).toBe('Invalid login credentials')
  })

  it('persists the session and emits events', async () => {
    const events: string[] = []
    const { data } = supabase.auth.onAuthStateChange((event) => {
      events.push(event)
    })
    await signIn('dupe@test.dev')
    expect((await supabase.auth.getSession()).data.session?.user.email).toBe('dupe@test.dev')
    await supabase.auth.signOut()
    expect((await supabase.auth.getSession()).data.session).toBeNull()
    data.subscription.unsubscribe()
    expect(events).toEqual(expect.arrayContaining(['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT']))
  })
})

describe('query layer on the real schema', () => {
  it('surfaces constraint errors like PostgREST and handles single/maybeSingle', async () => {
    await signIn('dupe@test.dev')
    const taken = await supabase.rpc('is_username_available', { p_username: 'dupe' })
    expect(taken.data).toBe(false)

    await signUp('other')
    const clash = await supabase.from('profiles').update({ username: 'dupe' }).not('id', 'is', null).select()
    expect(clash.error?.code).toBe('23505')

    const none = await supabase.from('profiles').select('id').eq('username', 'nobody').maybeSingle()
    expect(none).toMatchObject({ data: null, error: null })
    await signIn(ALEX.email, DEMO_PASSWORD)
    const many = await supabase.from('profiles').select('id').single()
    expect(many.error?.code).toBe('PGRST116')
  })

  it('reports missing functions and permission errors', async () => {
    expect((await supabase.rpc('no_such_function')).error?.code).toBe('PGRST202')
    const denied = await supabase.from('love_points').update({ balance: 1 }).not('couple_id', 'is', null)
    expect(denied.error?.code).toBe('42501')
  })

  it('uses supabase-js style insert/upsert/delete chaining', async () => {
    await signIn('other@test.dev')
    const me = (await supabase.auth.getUser()).data.user?.id ?? ''
    const first = await supabase.from('profile_private').upsert({ user_id: me, gender: 'x' }, { onConflict: 'user_id' }).select().single()
    expect(first.data).toMatchObject({ user_id: me, gender: 'x' })
    const second = await supabase.from('profile_private').upsert({ user_id: me, gender: 'y' }, { onConflict: 'user_id' }).select().single()
    expect(second.data).toMatchObject({ gender: 'y' })
    const removed = await supabase.from('profile_private').delete().eq('user_id', me).select()
    expect(removed.data).toHaveLength(1)
    const rows = await supabase.from('profile_private').select('*', { count: 'exact' })
    expect(rows).toMatchObject({ data: [], count: 0 })
  })
})

describe('couple flow, RLS, realtime, points and storage', () => {
  let coupleId = ''
  let alice = ''
  let bob = ''

  beforeAll(async () => {
    alice = await signUp('alice')
    const created = await supabase.rpc('create_couple', { p_timezone: 'UTC' }).single()
    expect(created.error).toBeNull()
    const couple = created.data as { id: string; code: string }
    coupleId = couple.id
    bob = await signUp('bob')
    const joined = await supabase.rpc('join_couple', { p_code: couple.code })
    expect(joined.data).toMatchObject({ status: 'connected', couple_id: coupleId })
  })

  it('keeps other couples out (RLS) while partners see the same rows', async () => {
    await signIn('alice@test.dev')
    const sent = await supabase.from('messages').insert({ couple_id: coupleId, sender_id: alice, kind: 'text', body: 'hello bob' }).select().single()
    expect(sent.error).toBeNull()

    await signIn('bob@test.dev')
    const seen = await supabase.from('messages').select('body').eq('couple_id', coupleId)
    expect(seen.data).toEqual([{ body: 'hello bob' }])

    await signUp('eve')
    const hidden = await supabase.from('messages').select('body').eq('couple_id', coupleId)
    expect(hidden).toMatchObject({ data: [], error: null })
    const forged = await supabase.from('messages').insert({ couple_id: coupleId, sender_id: alice, kind: 'text', body: 'let me in' })
    expect(forged.error?.code).toBe('42501')
    const anonRead = await (async () => {
      await supabase.auth.signOut()
      return supabase.from('messages').select('body')
    })()
    expect(anonRead.error).not.toBeNull()
  })

  it("delivers the partner's message to a postgres_changes subscriber (filtered and RLS-checked)", async () => {
    await signIn('bob@test.dev')
    const received: Row[] = []
    const other: Row[] = []
    const channel = supabase
      .channel(`couple:${coupleId}`, { config: { private: true } })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `couple_id=eq.${coupleId}` }, (p) => {
        received.push(p.new)
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'couple_id=eq.00000000-0000-4000-8000-000000000999' }, (p) => {
        other.push(p.new)
      })
    expect(await status(channel)).toBe('SUBSCRIBED')

    await signIn('alice@test.dev')
    const sent = await supabase.from('messages').insert({ couple_id: coupleId, sender_id: alice, kind: 'text', body: 'ping' })
    expect(sent.error).toBeNull()
    await backend.hub.idle()

    expect(received.map((r) => r.body)).toEqual(['ping'])
    expect(other).toEqual([])
    await supabase.removeChannel(channel)
  })

  it('refuses private channels of couples the user does not belong to', async () => {
    await signIn('eve@test.dev')
    const channel = supabase.channel(`couple:${coupleId}`, { config: { private: true } })
    expect(await status(channel)).toBe('CHANNEL_ERROR')
    await supabase.removeChannel(channel)
  })

  it('shares broadcast and presence between channels on a topic', async () => {
    await signIn('alice@test.dev')
    const topic = `couple:${coupleId}:typing`
    const events: unknown[] = []
    const syncs: number[] = []
    const listener = supabase
      .channel(topic, { config: { private: true } })
      .on('broadcast', { event: 'typing' }, (msg) => events.push(msg.payload))
      .on('presence', { event: 'sync' }, () => syncs.push(Object.keys(listener.presenceState()).length))
    const sender = supabase.channel(topic, { config: { private: true, broadcast: { self: false }, presence: { key: 'sender' } } })
    expect(await status(listener)).toBe('SUBSCRIBED')
    expect(await status(sender)).toBe('SUBSCRIBED')

    await sender.send({ type: 'broadcast', event: 'typing', payload: { typing: true } })
    await sender.track({ online: true })
    expect(events).toEqual([{ typing: true }])
    expect(listener.presenceState()).toMatchObject({ sender: [{ online: true }] })
    expect(syncs.length).toBeGreaterThan(0)
    await supabase.removeAllChannels()
  })

  it('runs the points and reward flow through RPCs', async () => {
    const db = await backend.db()
    await db.run({ kind: 'service' }, (tx) => tx.query(`update public.love_points set balance = 500, lifetime_earned = 500 where couple_id = $1`, [coupleId]))

    await signIn('alice@test.dev')
    const rewards = await supabase.from('rewards').select('id, points_required').eq('is_active', true).order('points_required').limit(1)
    const reward = (rewards.data as { id: string; points_required: number }[])[0]
    const requested = await supabase.rpc('request_reward', { p_reward: reward.id }).single()
    expect(requested.error).toBeNull()
    const redemption = requested.data as { id: string; status: string }
    expect(redemption.status).toBe('requested')
    expect((await supabase.rpc('respond_redemption', { p_id: redemption.id, p_action: 'accept' })).error?.message).toBe('cannot_respond_to_own_request')

    await signIn('bob@test.dev')
    expect((await supabase.rpc('respond_redemption', { p_id: redemption.id, p_action: 'accept' }).single()).data).toMatchObject({ status: 'accepted' })
    expect((await supabase.rpc('complete_redemption', { p_id: redemption.id }).single()).data).toMatchObject({ status: 'completed' })
    const balance = await supabase.from('love_points').select('balance').single()
    expect(Number((balance.data as Row).balance)).toBe(500 - reward.points_required)
    const ledger = await supabase.from('point_transactions').select('amount').eq('reason', 'reward_redemption')
    expect(ledger.data).toEqual([{ amount: -reward.points_required }])
  })

  it('enforces the storage policies, mime allow-list and signed urls', async () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })
    await signIn('alice@test.dev')
    const files = supabase.storage.from('couple-media')

    const own = await files.upload(`${coupleId}/${alice}/photo.png`, png, { contentType: 'image/png' })
    expect(own.error).toBeNull()
    const asBob = await files.upload(`${coupleId}/${bob}/photo.png`, png, { contentType: 'image/png' })
    expect(asBob.error?.message).toMatch(/row-level security/)
    const badMime = await files.upload(`${coupleId}/${alice}/evil.exe`, png, { contentType: 'application/x-msdownload' })
    expect(badMime.error).not.toBeNull()
    const again = await files.upload(`${coupleId}/${alice}/photo.png`, png, { contentType: 'image/png' })
    expect(again.error).not.toBeNull()

    const signed = await files.createSignedUrl(`${coupleId}/${alice}/photo.png`, 60)
    expect(signed.data?.signedUrl).toMatch(/^blob:/)

    await signIn('bob@test.dev')
    expect((await files.createSignedUrl(`${coupleId}/${alice}/photo.png`, 60)).data?.signedUrl).toMatch(/^blob:/)
    await signIn('eve@test.dev')
    expect((await files.createSignedUrl(`${coupleId}/${alice}/photo.png`, 60)).error).not.toBeNull()
    expect((await files.remove([`${coupleId}/${alice}/photo.png`])).data).toEqual([])

    await signIn('alice@test.dev')
    expect((await files.remove([`${coupleId}/${alice}/photo.png`])).data).toHaveLength(1)
    expect((await files.createSignedUrl(`${coupleId}/${alice}/photo.png`, 60)).error).not.toBeNull()
  })
})

describe('functions', () => {
  it('answers AI calls exactly like an unconfigured server and never fabricates a reply', async () => {
    const { data, error } = await supabase.functions.invoke('ai-assistant', { body: { prompt: 'hi' } })
    expect(data).toBeNull()
    expect(error?.name).toBe('FunctionsHttpError')
    const context = (error as unknown as { context: Response }).context
    expect(context.status).toBe(503)
    expect(await context.json()).toMatchObject({ error: { code: 'AI_NOT_CONFIGURED' } })
  })

  it('delete-account removes the user and its data, and signs out', async () => {
    const id = await signUp('leaving')
    expect((await supabase.functions.invoke('delete-account', { body: { confirm: 'nope' } })).error).not.toBeNull()
    expect(await supabase.functions.invoke('delete-account', { body: { confirm: 'DELETE' } })).toEqual({ data: { ok: true }, error: null })
    expect((await supabase.auth.getSession()).data.session).toBeNull()
    const rows = await (await backend.db()).run({ kind: 'service' }, (tx) => tx.query(`select 1 from public.profiles where id = $1`, [id]))
    expect(rows).toEqual([])
    expect((await supabase.auth.signInWithPassword({ email: 'leaving@test.dev', password: 'secret-pass' })).error).not.toBeNull()
  })

  it('names what is unsupported', () => {
    const unsupported = supabase.auth as unknown as { signInWithOAuth: () => void }
    expect(() => unsupported.signInWithOAuth()).toThrow(DemoUnsupportedError)
  })
})
