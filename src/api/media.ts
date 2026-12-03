import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import type { Row } from '@/types/database'

export const ALLOWED_MEDIA_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'video/quicktime',
  'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav',
] as const
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
}

export type MediaKind = 'image' | 'video' | 'audio'

/** Strips codec parameters, e.g. "audio/webm;codecs=opus" -> "audio/webm". */
export function baseMime(type: string): string {
  return type.split(';')[0].trim().toLowerCase()
}

export function mediaKindOf(mime: string): MediaKind | null {
  const m = baseMime(mime)
  if (!(ALLOWED_MEDIA_TYPES as readonly string[]).includes(m)) return null
  return m.split('/')[0] as MediaKind
}

/** Returns a user-facing error string if the file is not acceptable, otherwise null. */
export function validateMediaFile(file: { type: string; size: number }, maxBytes = MAX_MEDIA_BYTES): string | null {
  if (!mediaKindOf(file.type)) return 'That file type is not supported. Use JPG, PNG, WebP, GIF, MP4, WebM, MOV or common audio formats.'
  if (file.size <= 0) return 'That file is empty.'
  if (file.size > maxBytes) return `That file is too large (max ${Math.round(maxBytes / 1024 / 1024)} MB).`
  return null
}

export interface UploadOptions {
  coupleId: string
  userId: string
  durationMs?: number
  width?: number
  height?: number
}

/** Uploads a file to the private couple-media bucket and records it in `media`. */
export async function uploadCoupleMedia(file: Blob & { name?: string }, opts: UploadOptions): Promise<Row<'media'>> {
  const mime = baseMime(file.type)
  const problem = validateMediaFile({ type: mime, size: file.size })
  if (problem) throw new Error(problem)
  const supabase = getSupabase()
  const path = `${opts.coupleId}/${opts.userId}/${crypto.randomUUID()}.${EXT[mime]}`
  const up = await supabase.storage.from('couple-media').upload(path, file, { contentType: mime, upsert: false })
  if (up.error) throw new Error(up.error.message)
  const res = await supabase
    .from('media')
    .insert({
      couple_id: opts.coupleId,
      uploader_id: opts.userId,
      path,
      mime_type: mime,
      size_bytes: file.size,
      kind: mediaKindOf(mime),
      duration_ms: opts.durationMs ?? null,
      width: opts.width ?? null,
      height: opts.height ?? null,
    })
    .select('*')
    .single()
  if (res.error) {
    await supabase.storage.from('couple-media').remove([path])
    throw new Error(res.error.message)
  }
  return res.data as Row<'media'>
}

export async function uploadAvatar(file: File, userId: string): Promise<string> {
  const mime = baseMime(file.type)
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('Avatars must be JPG, PNG or WebP.')
  if (file.size > MAX_AVATAR_BYTES) throw new Error('Avatars must be 5 MB or smaller.')
  const path = `${userId}/${crypto.randomUUID()}.${EXT[mime]}`
  const up = await getSupabase().storage.from('avatars').upload(path, file, { contentType: mime, upsert: false })
  if (up.error) throw new Error(up.error.message)
  return path
}

export async function signedUrl(bucket: 'couple-media' | 'avatars', path: string, expiresIn = 3600): Promise<string> {
  const res = await getSupabase().storage.from(bucket).createSignedUrl(path, expiresIn)
  return unwrap(res).signedUrl
}

export async function fetchMedia(ids: string[]): Promise<Row<'media'>[]> {
  if (ids.length === 0) return []
  const res = await getSupabase().from('media').select('*').in('id', ids)
  return unwrap(res) ?? []
}

export async function deleteMedia(media: Pick<Row<'media'>, 'id' | 'path'>): Promise<void> {
  const supabase = getSupabase()
  const res = await supabase.from('media').delete().eq('id', media.id)
  if (res.error) throw new Error(res.error.message)
  await supabase.storage.from('couple-media').remove([media.path])
}
