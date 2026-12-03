import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import { fetchMedia } from './media'
import type { Row } from '@/types/database'

export type ScrapbookPage = Row<'scrapbook_pages'>

/** An item with what it displays resolved: the picture (photo / drawing / memory cover) and a label. */
export type ScrapbookItem = Row<'scrapbook_items'> & { media: Row<'media'> | null; label: string | null }

export interface ScrapbookData {
  pages: ScrapbookPage[]
  items: ScrapbookItem[]
}

export interface NewScrapbookItem {
  page_id: string
  kind: string
  content?: string | null
  media_id?: string | null
  memory_id?: string | null
  drawing_id?: string | null
  x: number
  y: number
  rotation?: number
  z_index: number
}

export type ScrapbookItemPatch = Partial<Pick<Row<'scrapbook_items'>, 'x' | 'y' | 'rotation' | 'z_index' | 'content'>>

const CHUNK = 40

function chunk<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

async function selectIn<T>(table: 'memories' | 'drawings' | 'memory_media', column: string, ids: string[]): Promise<T[]> {
  const out: T[] = []
  for (const part of chunk(ids)) {
    out.push(...((unwrap(await getSupabase().from(table).select('*').in(column, part)) ?? []) as T[]))
  }
  return out
}

export async function fetchScrapbook(coupleId: string): Promise<ScrapbookData> {
  const supabase = getSupabase()
  const pages = (unwrap(await supabase.from('scrapbook_pages').select('*').eq('couple_id', coupleId).order('position', { ascending: true }).limit(200)) ?? []) as ScrapbookPage[]
  const rows = (unwrap(await supabase.from('scrapbook_items').select('*').eq('couple_id', coupleId).limit(2000)) ?? []) as Row<'scrapbook_items'>[]

  const memoryIds = [...new Set(rows.flatMap((r) => (r.memory_id ? [r.memory_id] : [])))]
  const drawingIds = [...new Set(rows.flatMap((r) => (r.drawing_id ? [r.drawing_id] : [])))]
  const [memories, links, drawings] = await Promise.all([
    selectIn<Row<'memories'>>('memories', 'id', memoryIds),
    selectIn<Row<'memory_media'>>('memory_media', 'memory_id', memoryIds),
    selectIn<Row<'drawings'>>('drawings', 'id', drawingIds),
  ])

  const cover = new Map<string, string>()
  for (const l of [...links].sort((a, b) => a.position - b.position)) if (!cover.has(l.memory_id)) cover.set(l.memory_id, l.media_id)
  const memoryById = new Map(memories.map((m) => [m.id, m]))
  const drawingById = new Map(drawings.map((d) => [d.id, d]))

  const mediaIds = new Set<string>()
  for (const r of rows) {
    if (r.media_id) mediaIds.add(r.media_id)
    if (r.memory_id && cover.has(r.memory_id)) mediaIds.add(cover.get(r.memory_id) as string)
    const d = r.drawing_id ? drawingById.get(r.drawing_id) : undefined
    if (d?.media_id) mediaIds.add(d.media_id)
  }
  const media = new Map<string, Row<'media'>>()
  for (const part of chunk([...mediaIds])) for (const m of await fetchMedia(part)) media.set(m.id, m)

  const items = rows.map<ScrapbookItem>((r) => {
    const memory = r.memory_id ? memoryById.get(r.memory_id) : undefined
    const drawing = r.drawing_id ? drawingById.get(r.drawing_id) : undefined
    const mediaId = r.media_id ?? (r.memory_id ? cover.get(r.memory_id) : undefined) ?? drawing?.media_id ?? null
    return { ...r, media: mediaId ? (media.get(mediaId) ?? null) : null, label: memory?.title ?? drawing?.title ?? null }
  })
  return { pages, items }
}

export async function createScrapbookPage(coupleId: string, userId: string, input: { title: string; theme: string; position: number }): Promise<ScrapbookPage> {
  const res = await getSupabase()
    .from('scrapbook_pages')
    .insert({ ...input, couple_id: coupleId, created_by: userId })
    .select('*')
    .single()
  if (res.error) throw new Error(res.error.message)
  return res.data as ScrapbookPage
}

export async function updateScrapbookPage(pageId: string, patch: { title?: string; theme?: string }): Promise<void> {
  const res = await getSupabase().from('scrapbook_pages').update(patch).eq('id', pageId)
  if (res.error) throw new Error(res.error.message)
}

export async function deleteScrapbookPage(pageId: string): Promise<void> {
  const res = await getSupabase().from('scrapbook_pages').delete().eq('id', pageId)
  if (res.error) throw new Error(res.error.message)
}

export async function createScrapbookItem(coupleId: string, userId: string, input: NewScrapbookItem): Promise<Row<'scrapbook_items'>> {
  const res = await getSupabase()
    .from('scrapbook_items')
    .insert({
      page_id: input.page_id,
      kind: input.kind,
      content: input.content ?? null,
      media_id: input.media_id ?? null,
      memory_id: input.memory_id ?? null,
      drawing_id: input.drawing_id ?? null,
      x: input.x,
      y: input.y,
      rotation: input.rotation ?? 0,
      z_index: input.z_index,
      couple_id: coupleId,
      created_by: userId,
    })
    .select('*')
    .single()
  if (res.error) throw new Error(res.error.message)
  return res.data as Row<'scrapbook_items'>
}

export async function updateScrapbookItem(itemId: string, patch: ScrapbookItemPatch): Promise<void> {
  const res = await getSupabase().from('scrapbook_items').update(patch).eq('id', itemId)
  if (res.error) throw new Error(res.error.message)
}

export async function deleteScrapbookItem(itemId: string): Promise<void> {
  const res = await getSupabase().from('scrapbook_items').delete().eq('id', itemId)
  if (res.error) throw new Error(res.error.message)
}

/** Photos already in the couple's library, newest first. */
export async function fetchPhotoLibrary(coupleId: string): Promise<Row<'media'>[]> {
  return (unwrap(
    await getSupabase().from('media').select('*').eq('couple_id', coupleId).eq('kind', 'image').order('created_at', { ascending: false }).limit(60),
  ) ?? []) as Row<'media'>[]
}

export type DrawingWithMedia = Row<'drawings'> & { media: Row<'media'> | null }

export async function fetchDrawings(coupleId: string): Promise<DrawingWithMedia[]> {
  const drawings = (unwrap(
    await getSupabase().from('drawings').select('*').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(60),
  ) ?? []) as Row<'drawings'>[]
  const media = new Map<string, Row<'media'>>()
  const ids = [...new Set(drawings.flatMap((d) => (d.media_id ? [d.media_id] : [])))]
  for (const part of chunk(ids)) for (const m of await fetchMedia(part)) media.set(m.id, m)
  return drawings.map((d) => ({ ...d, media: d.media_id ? (media.get(d.media_id) ?? null) : null }))
}
