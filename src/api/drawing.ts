import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import { fetchMedia } from './media'
import type { Row } from '@/types/database'

/** Session list rows deliberately exclude the (potentially large) `strokes` column. */
export type DrawingSessionSummary = Omit<Row<'drawing_sessions'>, 'strokes'>
const SESSION_SUMMARY_COLS = 'id,couple_id,title,status,created_by,created_at,updated_at'

export async function listDrawingSessions(coupleId: string): Promise<DrawingSessionSummary[]> {
  const res = await getSupabase()
    .from('drawing_sessions')
    .select(SESSION_SUMMARY_COLS)
    .eq('couple_id', coupleId)
    .neq('status', 'discarded')
    .order('updated_at', { ascending: false })
    .limit(50)
  return unwrap(res) ?? []
}

export async function createDrawingSession(coupleId: string, userId: string, title: string): Promise<DrawingSessionSummary> {
  const res = await getSupabase()
    .from('drawing_sessions')
    .insert({ couple_id: coupleId, created_by: userId, title: title.trim().slice(0, 80) || 'Our drawing' })
    .select(SESSION_SUMMARY_COLS)
    .single()
  return unwrap(res)
}

export async function fetchDrawingSession(id: string): Promise<Row<'drawing_sessions'> | null> {
  const res = await getSupabase().from('drawing_sessions').select('*').eq('id', id).maybeSingle()
  return unwrap(res)
}

export async function deleteDrawingSession(id: string): Promise<void> {
  const res = await getSupabase().from('drawing_sessions').delete().eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

export class PersistConflictError extends Error {
  constructor() {
    super('The canvas changed too quickly to save. Your strokes are kept and will be retried.')
    this.name = 'PersistConflictError'
  }
}

const MAX_ATTEMPTS = 6

/**
 * Read-merge-write of `drawing_sessions.strokes` with optimistic concurrency: the UPDATE only applies if
 * `updated_at` is still the value we read (the table's trigger bumps it on every write). On a lost race we
 * re-read, re-merge and retry. `build` receives the stored jsonb and must return the full new array.
 */
export async function persistDrawingOps<T>(
  sessionId: string,
  build: (stored: unknown) => T[],
): Promise<{ ops: T[]; updatedAt: string; attempts: number }> {
  const supabase = getSupabase()
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const current = unwrap(await supabase.from('drawing_sessions').select('strokes,updated_at').eq('id', sessionId).single()) as {
      strokes: unknown
      updated_at: string
    }
    const ops = build(current.strokes)
    const res = await supabase
      .from('drawing_sessions')
      .update({ strokes: ops })
      .eq('id', sessionId)
      .eq('updated_at', current.updated_at)
      .select('updated_at')
    const rows = (unwrap(res) ?? []) as Array<{ updated_at: string }>
    if (rows.length > 0) return { ops, updatedAt: rows[0].updated_at, attempts: attempt }
    await new Promise((r) => setTimeout(r, 40 + Math.random() * 160 * attempt))
  }
  throw new PersistConflictError()
}

/** Fires `onChange` whenever the session row is updated by anyone (the caller refetches; payloads may be truncated). */
export function subscribeDrawingSession(sessionId: string, onChange: (updatedAt: string | null) => void): () => void {
  const supabase = getSupabase()
  const channel = supabase
    .channel(`drawing-session-${sessionId}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'drawing_sessions', filter: `id=eq.${sessionId}` }, (payload) => {
      const row = payload.new as { updated_at?: unknown }
      onChange(typeof row.updated_at === 'string' ? row.updated_at : null)
    })
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export async function saveDrawing(sessionId: string, title: string, mediaId: string): Promise<Row<'drawings'>> {
  return rpc<Row<'drawings'>>('save_drawing', { p_session: sessionId, p_title: title, p_media: mediaId })
}

export interface GalleryDrawing {
  drawing: Row<'drawings'>
  media: Row<'media'> | null
  /** Memory that shows this drawing: the one created by `save_drawing`, or one added later. */
  memoryId: string | null
}

export async function listGallery(coupleId: string): Promise<GalleryDrawing[]> {
  const supabase = getSupabase()
  const drawings = unwrap(
    await supabase.from('drawings').select('*').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(100),
  ) as Row<'drawings'>[] | null
  const list = drawings ?? []
  if (list.length === 0) return []
  const mediaIds = list.map((d) => d.media_id).filter((id): id is string => Boolean(id))
  const media = await fetchMedia(mediaIds)
  const memories = unwrap(await supabase.from('memories').select('id,drawing_id').in('drawing_id', list.map((d) => d.id))) as Array<{
    id: string
    drawing_id: string | null
  }> | null
  const memoryByDrawing = new Map<string, string>()
  for (const m of memories ?? []) if (m.drawing_id) memoryByDrawing.set(m.drawing_id, m.id)
  return list.map((drawing) => ({
    drawing,
    media: media.find((m) => m.id === drawing.media_id) ?? null,
    memoryId: memoryByDrawing.get(drawing.id) ?? drawing.memory_id,
  }))
}

/** Only the creator may delete (RLS). The memory created by `save_drawing` is intentionally left in place. */
export async function deleteDrawing(id: string): Promise<void> {
  const res = await getSupabase().from('drawings').delete().eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

/** Creates a memory that shows the drawing (used when its original memory was deleted). */
export async function addDrawingToMemory(args: {
  coupleId: string
  userId: string
  drawingId: string
  mediaId: string
  title: string
  date: string
}): Promise<Row<'memories'>> {
  const supabase = getSupabase()
  const memory = unwrap(
    await supabase
      .from('memories')
      .insert({
        couple_id: args.coupleId,
        created_by: args.userId,
        title: args.title.slice(0, 120),
        memory_date: args.date,
        description: 'Drawn together.',
        kind: 'special',
        drawing_id: args.drawingId,
      })
      .select('*')
      .single(),
  ) as Row<'memories'>
  const link = await supabase.from('memory_media').insert({ memory_id: memory.id, media_id: args.mediaId, couple_id: args.coupleId })
  if (link.error) {
    await supabase.from('memories').delete().eq('id', memory.id)
    throw new Error(link.error.message)
  }
  return memory
}

export async function downloadDrawingBlob(path: string): Promise<Blob> {
  const res = await getSupabase().storage.from('couple-media').download(path)
  if (res.error) throw new Error(res.error.message)
  return res.data
}
