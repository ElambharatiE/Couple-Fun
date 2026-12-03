import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import { deleteMedia, fetchMedia, uploadCoupleMedia } from './media'
import { planMediaLinks, type MemoryItem } from '@/features/memories/logic'
import type { Row } from '@/types/database'

export interface MemoryInput {
  title: string
  memory_date: string
  description: string | null
  location: string | null
  kind: string
  tagged_user_ids: string[]
}

/** An attachment in the editor: something already stored, or a file still to upload. */
export type MemoryAttachment = { type: 'existing'; mediaId: string } | { type: 'new'; file: File }

const CHUNK = 40

function chunk<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** Fetches every memory of the couple with its media (ordered by position). No embedded selects. */
export async function fetchMemories(coupleId: string): Promise<MemoryItem[]> {
  const supabase = getSupabase()
  const memories = (unwrap(
    await supabase.from('memories').select('*').eq('couple_id', coupleId).order('memory_date', { ascending: false }).limit(1000),
  ) ?? []) as Row<'memories'>[]
  if (memories.length === 0) return []

  const links: Row<'memory_media'>[] = []
  for (const ids of chunk(memories.map((m) => m.id))) {
    links.push(...((unwrap(await supabase.from('memory_media').select('*').in('memory_id', ids)) ?? []) as Row<'memory_media'>[]))
  }
  const media = new Map<string, Row<'media'>>()
  for (const ids of chunk([...new Set(links.map((l) => l.media_id))])) {
    for (const m of await fetchMedia(ids)) media.set(m.id, m)
  }

  return memories.map((memory) => ({
    ...memory,
    media: links
      .filter((l) => l.memory_id === memory.id && media.has(l.media_id))
      .sort((a, b) => a.position - b.position)
      .map((l) => media.get(l.media_id) as Row<'media'>),
  }))
}

async function uploadAll(files: File[], coupleId: string, userId: string): Promise<Row<'media'>[]> {
  const uploaded: Row<'media'>[] = []
  try {
    for (const file of files) uploaded.push(await uploadCoupleMedia(file, { coupleId, userId }))
  } catch (e) {
    await Promise.allSettled(uploaded.map((m) => deleteMedia(m)))
    throw e
  }
  return uploaded
}

export async function createMemory(coupleId: string, userId: string, input: MemoryInput, files: File[]): Promise<Row<'memories'>> {
  const supabase = getSupabase()
  const uploaded = await uploadAll(files, coupleId, userId)
  const res = await supabase
    .from('memories')
    .insert({ ...input, couple_id: coupleId, created_by: userId })
    .select('*')
    .single()
  if (res.error) {
    await Promise.allSettled(uploaded.map((m) => deleteMedia(m)))
    throw new Error(res.error.message)
  }
  const memory = res.data as Row<'memories'>
  if (uploaded.length > 0) {
    const link = await supabase
      .from('memory_media')
      .insert(uploaded.map((m, position) => ({ memory_id: memory.id, media_id: m.id, couple_id: coupleId, position })))
    if (link.error) throw new Error(`Memory saved, but attaching media failed: ${link.error.message}`)
  }
  return memory
}

export async function updateMemory(
  memory: MemoryItem,
  userId: string,
  input: MemoryInput,
  attachments: MemoryAttachment[],
): Promise<void> {
  const supabase = getSupabase()
  const coupleId = memory.couple_id
  const newFiles = attachments.filter((a): a is { type: 'new'; file: File } => a.type === 'new').map((a) => a.file)
  const uploaded = await uploadAll(newFiles, coupleId, userId)
  let next = 0
  const finalIds = attachments.map((a) => (a.type === 'existing' ? a.mediaId : uploaded[next++].id))

  const up = await supabase.from('memories').update(input).eq('id', memory.id)
  if (up.error) {
    await Promise.allSettled(uploaded.map((m) => deleteMedia(m)))
    throw new Error(up.error.message)
  }

  const existing = unwrap(await supabase.from('memory_media').select('*').eq('memory_id', memory.id)) as Row<'memory_media'>[]
  const plan = planMediaLinks(existing, finalIds)
  if (plan.remove.length > 0) {
    unwrap(await supabase.from('memory_media').delete().eq('memory_id', memory.id).in('media_id', plan.remove))
  }
  if (plan.add.length > 0) {
    unwrap(
      await supabase
        .from('memory_media')
        .insert(plan.add.map((l) => ({ memory_id: memory.id, media_id: l.media_id, couple_id: coupleId, position: l.position }))),
    )
  }
}

export async function deleteMemory(memoryId: string): Promise<void> {
  const res = await getSupabase().from('memories').delete().eq('id', memoryId)
  if (res.error) throw new Error(res.error.message)
}
