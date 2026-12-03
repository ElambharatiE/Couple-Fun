import { format, isSameDay, isSameYear, subDays } from 'date-fns'
import type { Row } from '@/types/database'

export const GROUP_WINDOW_MS = 5 * 60 * 1000
export const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '👍'] as const
export const MAX_BODY_LENGTH = 4000

export type SendStatus = 'sending' | 'failed'
export type ChatMessage = Row<'messages'> & { status?: SendStatus }
export type Reaction = Row<'message_reactions'>

export interface ChatCache {
  messages: ChatMessage[]
  reactions: Reaction[]
  hasMore: boolean
}

export const EMPTY_CACHE: ChatCache = { messages: [], reactions: [], hasMore: false }

function ts(iso: string): number {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

export function compareMessages(a: Pick<ChatMessage, 'created_at' | 'id'>, b: Pick<ChatMessage, 'created_at' | 'id'>): number {
  return ts(a.created_at) - ts(b.created_at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/** Merges message lists by id (incoming wins) and returns them oldest → newest. */
export function mergeMessages(existing: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>()
  for (const m of existing) byId.set(m.id, m)
  for (const m of incoming) byId.set(m.id, m)
  return [...byId.values()].sort(compareMessages)
}

/** Inserts or replaces one message (used for realtime INSERT events). */
export function upsertMessage(list: readonly ChatMessage[], row: ChatMessage): ChatMessage[] {
  return mergeMessages(list, [row])
}

/** Applies a realtime UPDATE only when the message is already loaded, so pagination stays contiguous. */
export function applyMessageUpdate(list: readonly ChatMessage[], row: Row<'messages'>): ChatMessage[] {
  if (!list.some((m) => m.id === row.id)) return [...list]
  return list.map((m) => (m.id === row.id ? { ...row } : m))
}

export function removeMessage(list: readonly ChatMessage[], id: string): ChatMessage[] {
  return list.filter((m) => m.id !== id)
}

export function setMessageStatus(list: readonly ChatMessage[], id: string, status: SendStatus | undefined): ChatMessage[] {
  return list.map((m) => {
    if (m.id !== id) return m
    const { status: _old, ...rest } = m
    return status ? { ...rest, status } : rest
  })
}

/** Replaces an optimistic message with the server row. Safe if the realtime echo already arrived. */
export function reconcileSent(list: readonly ChatMessage[], tempId: string, server: Row<'messages'>): ChatMessage[] {
  const without = tempId === server.id ? list : list.filter((m) => m.id !== tempId)
  return mergeMessages(without, [server])
}

export interface OptimisticInput {
  id: string
  coupleId: string
  senderId: string
  kind: Row<'messages'>['kind']
  body?: string | null
  mediaId?: string | null
  gifUrl?: string | null
  replyToId?: string | null
  now?: Date
}

export function buildOptimisticMessage(i: OptimisticInput): ChatMessage {
  return {
    id: i.id,
    couple_id: i.coupleId,
    sender_id: i.senderId,
    kind: i.kind,
    body: i.body ?? null,
    media_id: i.mediaId ?? null,
    gif_url: i.gifUrl ?? null,
    reply_to_id: i.replyToId ?? null,
    edited_at: null,
    deleted_at: null,
    read_at: null,
    created_at: (i.now ?? new Date()).toISOString(),
    status: 'sending',
  }
}

/** Merges the freshest page into the cache, keeping older pages and local pending messages. */
export function mergeLatestPage(prev: ChatCache | undefined, page: { messages: Row<'messages'>[]; hasMore: boolean }, reactions: Reaction[]): ChatCache {
  const covered = new Set(page.messages.map((m) => m.id))
  const keptReactions = (prev?.reactions ?? []).filter((r) => !covered.has(r.message_id))
  return {
    messages: mergeMessages(prev?.messages ?? [], page.messages),
    reactions: [...keptReactions, ...reactions],
    hasMore: prev ? prev.hasMore : page.hasMore,
  }
}

export function mergeOlderPage(prev: ChatCache, page: { messages: Row<'messages'>[]; hasMore: boolean }, reactions: Reaction[]): ChatCache {
  const covered = new Set(page.messages.map((m) => m.id))
  const keptReactions = prev.reactions.filter((r) => !covered.has(r.message_id))
  return { messages: mergeMessages(prev.messages, page.messages), reactions: [...keptReactions, ...reactions], hasMore: page.hasMore }
}

/** created_at of the oldest *server* message (skips unsent ones); the cursor for "load older". */
export function oldestCursor(messages: readonly ChatMessage[]): string | undefined {
  return messages.find((m) => !m.status)?.created_at
}

// Reactions ---------------------------------------------------------------------------------------

const sameReaction = (a: Pick<Reaction, 'message_id' | 'user_id' | 'emoji'>, b: Pick<Reaction, 'message_id' | 'user_id' | 'emoji'>) =>
  a.message_id === b.message_id && a.user_id === b.user_id && a.emoji === b.emoji

export function hasReaction(list: readonly Reaction[], key: Pick<Reaction, 'message_id' | 'user_id' | 'emoji'>): boolean {
  return list.some((r) => sameReaction(r, key))
}

export function addReactionLocal(list: readonly Reaction[], r: Reaction): Reaction[] {
  return hasReaction(list, r) ? [...list] : [...list, r]
}

export function removeReactionLocal(list: readonly Reaction[], key: Pick<Reaction, 'message_id' | 'user_id' | 'emoji'>): Reaction[] {
  return list.filter((r) => !sameReaction(r, key))
}

export interface ReactionSummary {
  emoji: string
  count: number
  mine: boolean
}

export function summarizeReactions(reactions: readonly Reaction[], meId: string): ReactionSummary[] {
  const map = new Map<string, ReactionSummary>()
  for (const r of [...reactions].sort((a, b) => ts(a.created_at) - ts(b.created_at))) {
    const cur = map.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false }
    cur.count += 1
    cur.mine = cur.mine || r.user_id === meId
    map.set(r.emoji, cur)
  }
  return [...map.values()]
}

export function reactionsByMessage(reactions: readonly Reaction[]): Map<string, Reaction[]> {
  const map = new Map<string, Reaction[]>()
  for (const r of reactions) {
    const list = map.get(r.message_id)
    if (list) list.push(r)
    else map.set(r.message_id, [r])
  }
  return map
}

// Timeline ----------------------------------------------------------------------------------------

export type TimelineItem =
  | { type: 'day'; key: string; label: string }
  | { type: 'message'; key: string; message: ChatMessage; mine: boolean; startsGroup: boolean; endsGroup: boolean }

export function dayKey(iso: string): string {
  return format(new Date(iso), 'yyyy-MM-dd')
}

export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (isSameDay(d, now)) return 'Today'
  if (isSameDay(d, subDays(now, 1))) return 'Yesterday'
  return format(d, isSameYear(d, now) ? 'EEEE, d MMM' : 'd MMM yyyy')
}

function sameRun(a: ChatMessage, b: ChatMessage): boolean {
  return (
    a.sender_id === b.sender_id &&
    a.kind !== 'system' &&
    b.kind !== 'system' &&
    dayKey(a.created_at) === dayKey(b.created_at) &&
    ts(b.created_at) - ts(a.created_at) <= GROUP_WINDOW_MS
  )
}

/** Flattens messages into day separators and messages flagged for bubble grouping. */
export function buildTimeline(messages: readonly ChatMessage[], meId: string, now: Date = new Date()): TimelineItem[] {
  const items: TimelineItem[] = []
  let lastDay = ''
  messages.forEach((m, i) => {
    const key = dayKey(m.created_at)
    if (key !== lastDay) {
      items.push({ type: 'day', key: `day-${key}`, label: dayLabel(m.created_at, now) })
      lastDay = key
    }
    const prev = messages[i - 1]
    const next = messages[i + 1]
    items.push({
      type: 'message',
      key: m.id,
      message: m,
      mine: m.sender_id === meId,
      startsGroup: !prev || !sameRun(prev, m),
      endsGroup: !next || !sameRun(m, next),
    })
  })
  return items
}

// Message helpers ---------------------------------------------------------------------------------

export type Receipt = 'sending' | 'failed' | 'sent' | 'read'

export function receiptOf(m: ChatMessage): Receipt {
  if (m.status) return m.status
  return m.read_at ? 'read' : 'sent'
}

export function canEditMessage(m: ChatMessage, meId: string): boolean {
  return m.sender_id === meId && m.kind === 'text' && !m.deleted_at && !m.status
}

export function canDeleteMessage(m: ChatMessage, meId: string): boolean {
  return m.sender_id === meId && m.kind !== 'system' && !m.deleted_at && !m.status
}

export function canReplyTo(m: ChatMessage): boolean {
  return !m.deleted_at && !m.status && m.kind !== 'system'
}

/** Short plain-text summary used for reply previews and the dashboard's "last message". */
export function messagePreview(m: Pick<ChatMessage, 'kind' | 'body' | 'deleted_at'>): string {
  if (m.deleted_at) return 'Message deleted'
  switch (m.kind) {
    case 'image':
      return '📷 Photo'
    case 'video':
      return '🎬 Video'
    case 'gif':
      return 'GIF'
    case 'voice':
      return '🎤 Voice message'
    case 'video_note':
      return '📹 Video message'
    default:
      return m.body?.trim() || ''
  }
}

export function searchLoaded(messages: readonly ChatMessage[], term: string): ChatMessage[] {
  const t = term.trim().toLowerCase()
  if (!t) return []
  return messages.filter((m) => !m.deleted_at && m.body?.toLowerCase().includes(t)).reverse()
}

/** Loaded matches plus server matches, newest first, without duplicates. */
export function mergeSearchResults(local: readonly ChatMessage[], server: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>()
  for (const m of [...server, ...local]) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => compareMessages(b, a))
}

export function isNearBottom(m: { scrollHeight: number; scrollTop: number; clientHeight: number }, threshold = 120): boolean {
  return m.scrollHeight - m.scrollTop - m.clientHeight <= threshold
}

export function formatDuration(ms: number | null | undefined): string {
  const total = Math.max(0, Math.round((ms ?? 0) / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** The DB only requires https; we additionally require an image URL so it renders in an <img>. */
export function validateGifUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value) return 'Paste a link to a GIF.'
  if (value.length > 2000) return 'That link is too long.'
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'That does not look like a valid link.'
  }
  if (url.protocol !== 'https:') return 'GIF links must start with https://.'
  if (!/\.(gif|webp)$/i.test(url.pathname)) return 'The link must point directly to a .gif or .webp file.'
  return null
}

export function normalizeBody(raw: string): string {
  return raw.replace(/\r\n/g, '\n').trim()
}

/** Maps send failures to short user-facing text. A blocked send deliberately stays vague. */
export function sendErrorMessage(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error ?? '')
  if (/\bblocked\b/.test(msg)) return "This message can't be delivered right now."
  if (/rate_limited/.test(msg)) return 'You are sending too fast. Try again in a moment.'
  if (/failed to fetch|network|load failed/i.test(msg)) return 'You appear to be offline.'
  return msg || 'Message failed to send.'
}
