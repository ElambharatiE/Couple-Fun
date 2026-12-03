import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import type { Row } from '@/types/database'
import type { SyncState } from '@/features/listen/syncCore'

export type WatchSession = Row<'watch_sessions'>
export type WatchProvider = 'youtube' | 'direct'

export async function listWatchSessions(coupleId: string): Promise<WatchSession[]> {
  const res = await getSupabase().from('watch_sessions').select('*').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(50)
  return unwrap(res) ?? []
}

export async function fetchWatchSession(id: string): Promise<WatchSession | null> {
  const res = await getSupabase().from('watch_sessions').select('*').eq('id', id).maybeSingle()
  return unwrap(res)
}

export async function createWatchSession(input: { coupleId: string; userId: string; title: string; provider: WatchProvider; sourceUrl: string }): Promise<WatchSession> {
  const res = await getSupabase()
    .from('watch_sessions')
    .insert({
      couple_id: input.coupleId,
      created_by: input.userId,
      updated_by: input.userId,
      title: input.title.trim().slice(0, 160),
      provider: input.provider,
      source_url: input.sourceUrl,
    })
    .select('*')
    .single()
  return unwrap(res)
}

export async function endWatchSession(id: string, userId: string): Promise<void> {
  const res = await getSupabase()
    .from('watch_sessions')
    .update({ status: 'ended', is_playing: false, updated_by: userId, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

export async function deleteWatchSession(id: string): Promise<void> {
  const res = await getSupabase().from('watch_sessions').delete().eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

export function watchRowToState(row: Pick<WatchSession, 'id' | 'is_playing' | 'position_seconds' | 'updated_by' | 'updated_at'>): SyncState {
  return {
    scope: row.id,
    isPlaying: row.is_playing,
    positionMs: Math.max(0, Math.round(row.position_seconds * 1000)),
    updatedAtMs: Date.parse(row.updated_at),
    updatedBy: row.updated_by,
  }
}

/** Stores playback state. `updated_at` is written explicitly because the table has no `set_updated_at` trigger. */
export async function persistWatchState(sessionId: string, userId: string, state: SyncState): Promise<void> {
  const res = await getSupabase()
    .from('watch_sessions')
    .update({
      is_playing: state.isPlaying,
      position_seconds: state.positionMs / 1000,
      updated_by: userId,
      updated_at: new Date(state.updatedAtMs).toISOString(),
    })
    .eq('id', sessionId)
    .eq('status', 'active')
  if (res.error) throw new Error(res.error.message)
}

/** Postgres-changes feed of one watch session row (state changes, ending); returns an unsubscribe function. */
export function subscribeWatchSession(sessionId: string, onChange: (session: WatchSession) => void): () => void {
  const supabase = getSupabase()
  const channel = supabase
    .channel(`watch-session-${sessionId}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'watch_sessions', filter: `id=eq.${sessionId}` }, (payload) => {
      const row = payload.new as Partial<WatchSession>
      if (typeof row.id === 'string' && typeof row.is_playing === 'boolean' && typeof row.position_seconds === 'number' && typeof row.updated_at === 'string') {
        onChange(row as WatchSession)
      }
    })
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

/** Notifies when a session is created, updated or deleted anywhere in the couple (history list). */
export function subscribeWatchList(coupleId: string, onChange: () => void): () => void {
  const supabase = getSupabase()
  const channel = supabase
    .channel(`watch-list-${coupleId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'watch_sessions', filter: `couple_id=eq.${coupleId}` }, onChange)
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}
