import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import { deleteMedia, fetchMedia, uploadCoupleMedia } from './media'
import { visibleEntries, type JournalEntry } from '@/features/journal/logic'
import type { Row } from '@/types/database'

export interface JournalInput {
  title: string | null
  body: string
  mood: string | null
  entry_date: string
  tags: string[]
  visibility: 'private' | 'shared'
}

export type JournalAttachment = { type: 'existing'; mediaId: string } | { type: 'new'; file: File }

const CHUNK = 40

function chunk<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** Entries the current user may read (RLS: shared, or own private) with their photos. */
export async function fetchJournal(coupleId: string, userId: string): Promise<JournalEntry[]> {
  const supabase = getSupabase()
  const rows = (unwrap(
    await supabase.from('journal_entries').select('*').eq('couple_id', coupleId).order('entry_date', { ascending: false }).limit(1000),
  ) ?? []) as Row<'journal_entries'>[]
  const entries = visibleEntries(rows, userId)
  if (entries.length === 0) return []

  const links: Row<'journal_media'>[] = []
  for (const ids of chunk(entries.map((e) => e.id))) {
    links.push(...((unwrap(await supabase.from('journal_media').select('*').in('journal_id', ids)) ?? []) as Row<'journal_media'>[]))
  }
  const media = new Map<string, Row<'media'>>()
  for (const ids of chunk([...new Set(links.map((l) => l.media_id))])) {
    for (const m of await fetchMedia(ids)) media.set(m.id, m)
  }
  return entries.map((e) => ({
    ...e,
    media: links.filter((l) => l.journal_id === e.id && media.has(l.media_id)).map((l) => media.get(l.media_id) as Row<'media'>),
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

async function linkMedia(journalId: string, coupleId: string, mediaIds: string[]): Promise<void> {
  if (mediaIds.length === 0) return
  const res = await getSupabase()
    .from('journal_media')
    .insert(mediaIds.map((media_id) => ({ journal_id: journalId, media_id, couple_id: coupleId })))
  if (res.error) throw new Error(`Entry saved, but attaching photos failed: ${res.error.message}`)
}

export async function createJournalEntry(coupleId: string, userId: string, input: JournalInput, files: File[]): Promise<Row<'journal_entries'>> {
  const uploaded = input.visibility === 'shared' ? await uploadAll(files, coupleId, userId) : []
  const res = await getSupabase()
    .from('journal_entries')
    .insert({ ...input, couple_id: coupleId, author_id: userId })
    .select('*')
    .single()
  if (res.error) {
    await Promise.allSettled(uploaded.map((m) => deleteMedia(m)))
    throw new Error(res.error.message)
  }
  const entry = res.data as Row<'journal_entries'>
  await linkMedia(entry.id, coupleId, uploaded.map((m) => m.id))
  return entry
}

/**
 * Updates an entry and syncs its photos. Photos are only kept on shared entries: media rows and
 * storage objects are readable by the whole couple, so a private entry can't hold private photos.
 */
export async function updateJournalEntry(entry: JournalEntry, userId: string, input: JournalInput, attachments: JournalAttachment[]): Promise<void> {
  const supabase = getSupabase()
  const coupleId = entry.couple_id
  const wanted = input.visibility === 'shared' ? attachments : []
  const uploaded = await uploadAll(
    wanted.flatMap((a) => (a.type === 'new' ? [a.file] : [])),
    coupleId,
    userId,
  )
  const keepIds = wanted.flatMap((a) => (a.type === 'existing' ? [a.mediaId] : []))

  const up = await supabase.from('journal_entries').update(input).eq('id', entry.id)
  if (up.error) {
    await Promise.allSettled(uploaded.map((m) => deleteMedia(m)))
    throw new Error(up.error.message)
  }

  const current = entry.media.map((m) => m.id)
  const remove = current.filter((id) => !keepIds.includes(id))
  if (remove.length > 0) unwrap(await supabase.from('journal_media').delete().eq('journal_id', entry.id).in('media_id', remove))
  await linkMedia(entry.id, coupleId, uploaded.map((m) => m.id))
}

export async function deleteJournalEntry(entryId: string): Promise<void> {
  const res = await getSupabase().from('journal_entries').delete().eq('id', entryId)
  if (res.error) throw new Error(res.error.message)
}
