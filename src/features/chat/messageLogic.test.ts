import { describe, expect, it } from 'vitest'
import {
  addReactionLocal,
  applyMessageUpdate,
  buildOptimisticMessage,
  buildTimeline,
  canDeleteMessage,
  canEditMessage,
  formatDuration,
  isNearBottom,
  mergeLatestPage,
  mergeMessages,
  mergeOlderPage,
  mergeSearchResults,
  normalizeBody,
  oldestCursor,
  reactionsByMessage,
  receiptOf,
  reconcileSent,
  removeReactionLocal,
  searchLoaded,
  sendErrorMessage,
  setMessageStatus,
  summarizeReactions,
  upsertMessage,
  validateGifUrl,
  type ChatMessage,
  type Reaction,
} from './messageLogic'

const ME = 'me'
const THEM = 'them'

function msg(id: string, at: string, over: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    couple_id: 'c',
    sender_id: THEM,
    kind: 'text',
    body: `body ${id}`,
    media_id: null,
    gif_url: null,
    reply_to_id: null,
    edited_at: null,
    deleted_at: null,
    read_at: null,
    created_at: at,
    ...over,
  }
}

function reaction(messageId: string, userId: string, emoji: string, at = '2025-01-01T10:00:00Z'): Reaction {
  return { message_id: messageId, user_id: userId, emoji, couple_id: 'c', created_at: at }
}

describe('merging and pagination', () => {
  it('sorts oldest to newest and dedupes by id with incoming winning', () => {
    const a = msg('a', '2025-01-01T10:00:00Z')
    const b = msg('b', '2025-01-01T11:00:00Z')
    const bEdited = { ...b, body: 'changed' }
    const merged = mergeMessages([b, a], [bEdited])
    expect(merged.map((m) => m.id)).toEqual(['a', 'b'])
    expect(merged[1].body).toBe('changed')
  })

  it('breaks created_at ties deterministically by id', () => {
    const at = '2025-01-01T10:00:00Z'
    expect(mergeMessages([msg('b', at)], [msg('a', at)]).map((m) => m.id)).toEqual(['a', 'b'])
  })

  it('only applies realtime updates to messages that are already loaded', () => {
    const list = [msg('a', '2025-01-01T10:00:00Z')]
    expect(applyMessageUpdate(list, msg('zzz', '2024-01-01T00:00:00Z'))).toHaveLength(1)
    expect(applyMessageUpdate(list, msg('a', '2025-01-01T10:00:00Z', { deleted_at: 'x', body: null }))[0].deleted_at).toBe('x')
  })

  it('keeps older pages when the latest page is refetched and keeps hasMore', () => {
    const old = msg('old', '2025-01-01T09:00:00Z')
    const first = msg('m1', '2025-01-01T10:00:00Z')
    const prev = { messages: [old, first], reactions: [reaction('old', THEM, '👍')], hasMore: false }
    const next = mergeLatestPage(prev, { messages: [first, msg('m2', '2025-01-01T11:00:00Z')], hasMore: true }, [reaction('m1', ME, '❤️')])
    expect(next.messages.map((m) => m.id)).toEqual(['old', 'm1', 'm2'])
    expect(next.hasMore).toBe(false)
    expect(next.reactions.map((r) => r.message_id).sort()).toEqual(['m1', 'old'])
  })

  it('takes hasMore from the page on first load', () => {
    expect(mergeLatestPage(undefined, { messages: [], hasMore: true }, []).hasMore).toBe(true)
  })

  it('prepends older pages and replaces reactions for covered messages', () => {
    const prev = { messages: [msg('m2', '2025-01-02T10:00:00Z')], reactions: [], hasMore: true }
    const next = mergeOlderPage(prev, { messages: [msg('m1', '2025-01-01T10:00:00Z')], hasMore: false }, [reaction('m1', ME, '😂')])
    expect(next.messages.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(next.hasMore).toBe(false)
    expect(next.reactions).toHaveLength(1)
  })

  it('uses the oldest server message as the cursor, ignoring unsent ones', () => {
    const pending = { ...msg('p', '2020-01-01T00:00:00Z'), status: 'sending' as const }
    expect(oldestCursor([pending, msg('a', '2025-01-01T10:00:00Z')])).toBe('2025-01-01T10:00:00Z')
    expect(oldestCursor([])).toBeUndefined()
  })
})

describe('optimistic sending', () => {
  it('builds a sending message and reconciles it with the server row', () => {
    const optimistic = buildOptimisticMessage({ id: 'x', coupleId: 'c', senderId: ME, kind: 'text', body: 'hi', now: new Date('2025-01-01T10:00:00Z') })
    expect(receiptOf(optimistic)).toBe('sending')
    const server = msg('x', '2025-01-01T10:00:01Z', { sender_id: ME, body: 'hi' })
    const list = reconcileSent([optimistic], 'x', server)
    expect(list).toHaveLength(1)
    expect(list[0].status).toBeUndefined()
    expect(list[0].created_at).toBe('2025-01-01T10:00:01Z')
  })

  it('does not duplicate when the realtime echo arrives before the response', () => {
    const optimistic = buildOptimisticMessage({ id: 'x', coupleId: 'c', senderId: ME, kind: 'text', body: 'hi' })
    const server = msg('x', '2025-01-01T10:00:01Z', { sender_id: ME })
    const afterEcho = upsertMessage([optimistic], server)
    expect(afterEcho).toHaveLength(1)
    expect(reconcileSent(afterEcho, 'x', server)).toHaveLength(1)
  })

  it('marks failures and recovers with a retry status', () => {
    const optimistic = buildOptimisticMessage({ id: 'x', coupleId: 'c', senderId: ME, kind: 'text', body: 'hi' })
    const failed = setMessageStatus([optimistic], 'x', 'failed')
    expect(receiptOf(failed[0])).toBe('failed')
    expect(setMessageStatus(failed, 'x', undefined)[0].status).toBeUndefined()
  })

  it('reports read receipts from read_at only', () => {
    expect(receiptOf(msg('a', '2025-01-01T10:00:00Z', { sender_id: ME }))).toBe('sent')
    expect(receiptOf(msg('a', '2025-01-01T10:00:00Z', { sender_id: ME, read_at: '2025-01-01T10:05:00Z' }))).toBe('read')
  })

  it('only allows editing own live text and deleting own live messages', () => {
    const mine = msg('a', '2025-01-01T10:00:00Z', { sender_id: ME })
    expect(canEditMessage(mine, ME)).toBe(true)
    expect(canEditMessage({ ...mine, kind: 'image' }, ME)).toBe(false)
    expect(canEditMessage(msg('b', '2025-01-01T10:00:00Z'), ME)).toBe(false)
    expect(canDeleteMessage({ ...mine, deleted_at: 'x' }, ME)).toBe(false)
    expect(canDeleteMessage({ ...mine, kind: 'system' }, ME)).toBe(false)
  })
})

describe('timeline grouping', () => {
  it('adds a day separator per day and groups same-sender messages within 5 minutes', () => {
    const now = new Date('2025-01-02T12:00:00')
    const items = buildTimeline(
      [
        msg('a', '2025-01-01T10:00:00'),
        msg('b', '2025-01-01T10:02:00'),
        msg('c', '2025-01-01T10:30:00'),
        msg('d', '2025-01-01T10:31:00', { sender_id: ME }),
        msg('e', '2025-01-02T09:00:00', { sender_id: ME }),
      ],
      ME,
      now,
    )
    expect(items.filter((i) => i.type === 'day').map((i) => (i.type === 'day' ? i.label : ''))).toEqual(['Yesterday', 'Today'])
    const flags = items.flatMap((i) => (i.type === 'message' ? [[i.message.id, i.startsGroup, i.endsGroup, i.mine] as const] : []))
    expect(flags).toEqual([
      ['a', true, false, false],
      ['b', false, true, false],
      ['c', true, true, false],
      ['d', true, true, true],
      ['e', true, true, true],
    ])
  })

  it('never groups system messages', () => {
    const items = buildTimeline([msg('a', '2025-01-01T10:00:00', { kind: 'system' }), msg('b', '2025-01-01T10:01:00', { kind: 'system' })], ME)
    const groups = items.filter((i) => i.type === 'message').map((i) => (i.type === 'message' ? i.startsGroup && i.endsGroup : false))
    expect(groups).toEqual([true, true])
  })
})

describe('reactions', () => {
  it('toggles locally without duplicates and summarises per emoji', () => {
    let list: Reaction[] = []
    list = addReactionLocal(list, reaction('m', ME, '❤️'))
    list = addReactionLocal(list, reaction('m', ME, '❤️'))
    list = addReactionLocal(list, reaction('m', THEM, '❤️', '2025-01-01T10:01:00Z'))
    list = addReactionLocal(list, reaction('m', THEM, '😂'))
    expect(list).toHaveLength(3)
    expect(summarizeReactions(list, ME)).toEqual([
      { emoji: '❤️', count: 2, mine: true },
      { emoji: '😂', count: 1, mine: false },
    ])
    list = removeReactionLocal(list, { message_id: 'm', user_id: ME, emoji: '❤️' })
    expect(summarizeReactions(list, ME).find((s) => s.emoji === '❤️')).toEqual({ emoji: '❤️', count: 1, mine: false })
    expect(reactionsByMessage(list).get('m')).toHaveLength(2)
  })
})

describe('search and helpers', () => {
  it('searches loaded messages case-insensitively, skipping deleted ones, and merges with server hits', () => {
    const a = msg('a', '2025-01-01T10:00:00Z', { body: 'Hello World' })
    const b = msg('b', '2025-01-01T11:00:00Z', { body: 'hello again', deleted_at: 'x' })
    const local = searchLoaded([a, b], 'WORLD')
    expect(local.map((m) => m.id)).toEqual(['a'])
    const server = msg('old', '2024-01-01T10:00:00Z', { body: 'hello world' })
    expect(mergeSearchResults(local, [server, a]).map((m) => m.id)).toEqual(['a', 'old'])
    expect(searchLoaded([a], '  ')).toEqual([])
  })

  it('detects near-bottom scroll positions', () => {
    expect(isNearBottom({ scrollHeight: 1000, scrollTop: 450, clientHeight: 500 })).toBe(true)
    expect(isNearBottom({ scrollHeight: 1000, scrollTop: 100, clientHeight: 500 })).toBe(false)
  })

  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(65_400)).toBe('1:05')
    expect(formatDuration(3_725_000)).toBe('1:02:05')
    expect(formatDuration(null)).toBe('0:00')
  })

  it('validates GIF links against the https-only DB constraint', () => {
    expect(validateGifUrl('https://media.giphy.com/x/giphy.gif')).toBeNull()
    expect(validateGifUrl('https://example.com/a.webp?x=1')).toBeNull()
    expect(validateGifUrl('http://example.com/a.gif')).toMatch(/https/)
    expect(validateGifUrl('https://example.com/page')).toMatch(/\.gif/)
    expect(validateGifUrl('nope')).toMatch(/valid/)
    expect(validateGifUrl('  ')).toMatch(/Paste/)
  })

  it('normalises bodies and keeps blocked errors vague', () => {
    expect(normalizeBody('  hi\r\nthere  ')).toBe('hi\nthere')
    expect(sendErrorMessage(new Error('blocked'))).not.toMatch(/block/i)
    expect(sendErrorMessage(new Error('Failed to fetch'))).toMatch(/offline/)
  })
})
