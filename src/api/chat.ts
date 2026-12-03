import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import type { Row } from '@/types/database'

export const MESSAGE_PAGE_SIZE = 50
const REACTION_CHUNK = 100

export type MessageKind = 'text' | 'image' | 'video' | 'gif' | 'voice' | 'video_note' | 'system'

export interface NewMessage {
  /** Client-generated id so retries are idempotent and realtime echoes can be de-duplicated. */
  id: string
  coupleId: string
  senderId: string
  kind: MessageKind
  body?: string | null
  mediaId?: string | null
  gifUrl?: string | null
  replyToId?: string | null
}

export interface MessagePage {
  /** Ascending by created_at. */
  messages: Row<'messages'>[]
  hasMore: boolean
}

/** Escapes LIKE wildcards so user input is matched literally. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** Keyset pagination: newest page first, then pass the oldest created_at as `before`. */
export async function fetchMessagePage(coupleId: string, before?: string, limit = MESSAGE_PAGE_SIZE): Promise<MessagePage> {
  let q = getSupabase().from('messages').select('*').eq('couple_id', coupleId)
  if (before) q = q.lt('created_at', before)
  const rows = unwrap(await q.order('created_at', { ascending: false }).limit(limit)) as Row<'messages'>[] | null
  const desc = rows ?? []
  return { messages: [...desc].reverse(), hasMore: desc.length >= limit }
}

export async function fetchMessage(id: string): Promise<Row<'messages'> | null> {
  return unwrap(await getSupabase().from('messages').select('*').eq('id', id).maybeSingle()) as Row<'messages'> | null
}

export async function searchMessages(coupleId: string, term: string, limit = 50): Promise<Row<'messages'>[]> {
  const t = term.trim()
  if (!t) return []
  const res = await getSupabase()
    .from('messages')
    .select('*')
    .eq('couple_id', coupleId)
    .is('deleted_at', null)
    .ilike('body', `%${escapeLike(t)}%`)
    .order('created_at', { ascending: false })
    .limit(limit)
  return (unwrap(res) as Row<'messages'>[] | null) ?? []
}

export async function fetchReactionsFor(coupleId: string, messageIds: string[]): Promise<Row<'message_reactions'>[]> {
  const out: Row<'message_reactions'>[] = []
  for (let i = 0; i < messageIds.length; i += REACTION_CHUNK) {
    const chunk = messageIds.slice(i, i + REACTION_CHUNK)
    const res = await getSupabase().from('message_reactions').select('*').eq('couple_id', coupleId).in('message_id', chunk)
    out.push(...((unwrap(res) as Row<'message_reactions'>[] | null) ?? []))
  }
  return out
}

export async function sendMessage(m: NewMessage): Promise<Row<'messages'>> {
  const res = await getSupabase()
    .from('messages')
    .insert({
      id: m.id,
      couple_id: m.coupleId,
      sender_id: m.senderId,
      kind: m.kind,
      body: m.body ?? null,
      media_id: m.mediaId ?? null,
      gif_url: m.gifUrl ?? null,
      reply_to_id: m.replyToId ?? null,
    })
    .select('*')
    .single()
  return unwrap(res) as Row<'messages'>
}

/** True when an insert failed because the row (same client id) already exists, i.e. a retry of a send that succeeded. */
export function isDuplicateError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '')
  return /duplicate key|already exists|23505/i.test(msg)
}

export async function editMessage(id: string, body: string): Promise<Row<'messages'>> {
  const res = await getSupabase().from('messages').update({ body }).eq('id', id).select('*').single()
  return unwrap(res) as Row<'messages'>
}

/** Soft delete: the DB trigger clears body/media/gif and keeps the row. */
export async function deleteMessage(id: string): Promise<Row<'messages'>> {
  const res = await getSupabase().from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', id).select('*').single()
  return unwrap(res) as Row<'messages'>
}

export async function addReaction(r: { messageId: string; coupleId: string; userId: string; emoji: string }): Promise<void> {
  const res = await getSupabase()
    .from('message_reactions')
    .insert({ message_id: r.messageId, couple_id: r.coupleId, user_id: r.userId, emoji: r.emoji })
  if (res.error && !/duplicate|23505/i.test(res.error.message)) throw new Error(res.error.message)
}

export async function removeReaction(r: { messageId: string; userId: string; emoji: string }): Promise<void> {
  const res = await getSupabase().from('message_reactions').delete().eq('message_id', r.messageId).eq('user_id', r.userId).eq('emoji', r.emoji)
  if (res.error) throw new Error(res.error.message)
}

/** Marks partner messages as read. The server only stamps read_at when the caller's read_receipts setting is on. */
export async function markMessagesRead(): Promise<number> {
  return (await rpc<number>('mark_messages_read')) ?? 0
}

export async function fetchLastReadAt(coupleId: string, userId: string): Promise<string | null> {
  const res = await getSupabase().from('couple_members').select('last_read_at').eq('couple_id', coupleId).eq('user_id', userId).maybeSingle()
  const row = unwrap(res) as { last_read_at: string | null } | null
  return row?.last_read_at ?? null
}

/** Partner messages not yet read. Uses last_read_at too because read_at stays null when the reader disabled receipts. */
export async function fetchUnreadCount(coupleId: string, userId: string, cap = 100): Promise<number> {
  const lastRead = await fetchLastReadAt(coupleId, userId)
  let q = getSupabase().from('messages').select('id').eq('couple_id', coupleId).neq('sender_id', userId).is('read_at', null).is('deleted_at', null)
  if (lastRead) q = q.gt('created_at', lastRead)
  const rows = unwrap(await q.limit(cap)) as { id: string }[] | null
  return rows?.length ?? 0
}

export async function fetchLastMessage(coupleId: string): Promise<Row<'messages'> | null> {
  const res = await getSupabase().from('messages').select('*').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(1)
  return ((unwrap(res) as Row<'messages'>[] | null) ?? [])[0] ?? null
}
