import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import type { Row } from '@/types/database'
import type { SyncState } from '@/features/listen/syncCore'
import { oEmbedUrl, parseOEmbed, type ListenProvider } from '@/features/listen/urlParser'

export type Playlist = Row<'playlists'>
export type PlaylistItem = Row<'playlist_items'>

export async function listPlaylists(coupleId: string): Promise<Playlist[]> {
  const res = await getSupabase().from('playlists').select('*').eq('couple_id', coupleId).order('created_at', { ascending: true })
  return unwrap(res) ?? []
}

export async function createPlaylist(coupleId: string, userId: string, name: string): Promise<Playlist> {
  const res = await getSupabase()
    .from('playlists')
    .insert({ couple_id: coupleId, created_by: userId, name: name.trim().slice(0, 80) || 'Our playlist' })
    .select('*')
    .single()
  return unwrap(res)
}

export async function deletePlaylist(id: string): Promise<void> {
  const res = await getSupabase().from('playlists').delete().eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

/** All queue items of the couple (a couple has a handful of playlists, so one query is enough). */
export async function listPlaylistItems(coupleId: string): Promise<PlaylistItem[]> {
  const res = await getSupabase()
    .from('playlist_items')
    .select('*')
    .eq('couple_id', coupleId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(500)
  return unwrap(res) ?? []
}

export interface NewPlaylistItem {
  coupleId: string
  playlistId: string
  userId: string
  title: string
  artist: string | null
  provider: ListenProvider
  url: string
  externalId: string | null
  position: number
}

export async function addPlaylistItem(item: NewPlaylistItem): Promise<PlaylistItem> {
  const res = await getSupabase()
    .from('playlist_items')
    .insert({
      couple_id: item.coupleId,
      playlist_id: item.playlistId,
      added_by: item.userId,
      title: item.title.trim().slice(0, 160),
      artist: item.artist ? item.artist.trim().slice(0, 160) : null,
      provider: item.provider,
      external_url: item.url,
      external_id: item.externalId,
      position: item.position,
    })
    .select('*')
    .single()
  return unwrap(res)
}

export async function removePlaylistItem(id: string): Promise<void> {
  const res = await getSupabase().from('playlist_items').delete().eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

export async function updateItemPositions(updates: ReadonlyArray<{ id: string; position: number }>): Promise<void> {
  const supabase = getSupabase()
  const results = await Promise.all(updates.map((u) => supabase.from('playlist_items').update({ position: u.position }).eq('id', u.id)))
  const failed = results.find((r) => r.error)
  if (failed?.error) throw new Error(failed.error.message)
}

/** Looks up a YouTube video title via oEmbed. Returns null on any failure (offline, private video, CORS) so the UI can ask the user. */
export async function fetchYouTubeMeta(videoUrl: string, timeoutMs = 6000): Promise<{ title: string; author: string | null } | null> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(oEmbedUrl(videoUrl), { signal: controller.signal })
    if (!res.ok) return null
    return parseOEmbed((await res.json()) as unknown)
  } catch {
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

/** Notifies when the couple's queue items change (partner added, removed or reordered something). */
export function subscribePlaylistItems(coupleId: string, onChange: () => void): () => void {
  const supabase = getSupabase()
  const channel = supabase
    .channel(`playlist-items-${coupleId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'playlist_items', filter: `couple_id=eq.${coupleId}` }, onChange)
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export type ListenSessionRow = Row<'listen_sessions'>

export async function fetchListenSession(coupleId: string): Promise<ListenSessionRow | null> {
  const res = await getSupabase().from('listen_sessions').select('*').eq('couple_id', coupleId).maybeSingle()
  return unwrap(res)
}

export function listenRowToState(row: ListenSessionRow): SyncState {
  return {
    scope: row.current_item_id,
    isPlaying: row.is_playing,
    positionMs: Math.max(0, row.position_ms),
    updatedAtMs: Date.parse(row.updated_at),
    updatedBy: row.updated_by,
  }
}

/**
 * Stores the shared state. `updated_at` is written explicitly (the table has no `set_updated_at` trigger), so it is
 * the writing client's clock and is what the partner's last-writer-wins comparison uses.
 */
export async function upsertListenSession(coupleId: string, userId: string, playlistId: string | null, state: SyncState): Promise<void> {
  const res = await getSupabase()
    .from('listen_sessions')
    .upsert(
      {
        couple_id: coupleId,
        playlist_id: playlistId,
        current_item_id: state.scope,
        is_playing: state.isPlaying,
        position_ms: Math.round(state.positionMs),
        updated_by: userId,
        updated_at: new Date(state.updatedAtMs).toISOString(),
      },
      { onConflict: 'couple_id' },
    )
  if (res.error) throw new Error(res.error.message)
}

/** Postgres-changes feed of the couple's listen row; returns an unsubscribe function. */
export function subscribeListenSession(coupleId: string, onState: (state: SyncState) => void): () => void {
  const supabase = getSupabase()
  const channel = supabase
    .channel(`listen-session-${coupleId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'listen_sessions', filter: `couple_id=eq.${coupleId}` }, (payload) => {
      if (payload.eventType === 'DELETE') return
      const row = payload.new as Partial<ListenSessionRow>
      if (typeof row.is_playing !== 'boolean' || typeof row.position_ms !== 'number' || typeof row.updated_at !== 'string') return
      onState({
        scope: row.current_item_id ?? null,
        isPlaying: row.is_playing,
        positionMs: Math.max(0, row.position_ms),
        updatedAtMs: Date.parse(row.updated_at),
        updatedBy: row.updated_by ?? null,
      })
    })
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}
