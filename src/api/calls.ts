import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import { sendMessage } from './chat'
import type { Row } from '@/types/database'

export type DbCallKind = 'audio' | 'video'
export type TerminalStatus = 'ended' | 'declined' | 'missed'

export async function createCallSession(coupleId: string, userId: string, kind: DbCallKind): Promise<Row<'call_sessions'>> {
  const res = await getSupabase().from('call_sessions').insert({ couple_id: coupleId, kind, initiated_by: userId, status: 'ringing' }).select('*').single()
  return unwrap(res) as Row<'call_sessions'>
}

/** ringing → active. Returns false if someone else (or a cancel) got there first. */
export async function acceptCallSession(id: string): Promise<boolean> {
  const res = await getSupabase()
    .from('call_sessions')
    .update({ status: 'active', started_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'ringing')
    .select('id')
  return ((unwrap(res) as { id: string }[] | null) ?? []).length > 0
}

/** Moves a ringing/active call to a terminal status; no-op if it already ended. */
export async function endCallSession(id: string, status: TerminalStatus): Promise<void> {
  const res = await getSupabase()
    .from('call_sessions')
    .update({ status, ended_at: new Date().toISOString() })
    .eq('id', id)
    .in('status', ['ringing', 'active'])
  if (res.error) throw new Error(res.error.message)
}

export async function fetchCallSession(id: string): Promise<Row<'call_sessions'> | null> {
  return unwrap(await getSupabase().from('call_sessions').select('*').eq('id', id).maybeSingle()) as Row<'call_sessions'> | null
}

/** A partner call that is still ringing (covers the case where the INSERT event was missed). */
export async function fetchRingingCall(coupleId: string, userId: string, sinceIso: string): Promise<Row<'call_sessions'> | null> {
  const res = await getSupabase()
    .from('call_sessions')
    .select('*')
    .eq('couple_id', coupleId)
    .eq('status', 'ringing')
    .neq('initiated_by', userId)
    .gt('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(1)
  return ((unwrap(res) as Row<'call_sessions'>[] | null) ?? [])[0] ?? null
}

/** Best-effort "missed call" line in the chat; it also triggers the partner's new-message notification. */
export async function postMissedCallMessage(coupleId: string, userId: string, kind: DbCallKind): Promise<void> {
  await sendMessage({
    id: crypto.randomUUID(),
    coupleId,
    senderId: userId,
    kind: 'system',
    body: kind === 'video' ? 'Missed video call' : 'Missed voice call',
  })
}
