import { extractYouTubeId, youtubeWatchUrl } from '@/features/listen/urlParser'

export type DirectFormat = 'mp4' | 'webm' | 'ogv' | 'm4v' | 'mov' | 'hls'

export type WatchSource =
  | { kind: 'youtube'; url: string; videoId: string }
  | { kind: 'direct'; url: string; format: DirectFormat }
  | { kind: 'external'; url: string; service: string }

export type WatchParseResult = { ok: true; value: WatchSource } | { ok: false; error: string }

const DIRECT_EXT: Record<string, DirectFormat> = {
  mp4: 'mp4',
  webm: 'webm',
  ogv: 'ogv',
  m4v: 'm4v',
  mov: 'mov',
  m3u8: 'hls',
}

/** Streaming services that cannot be embedded or controlled from another site. */
const EXTERNAL_SERVICES: Array<[RegExp, string]> = [
  [/(^|\.)netflix\.com$/, 'Netflix'],
  [/(^|\.)primevideo\.com$/, 'Prime Video'],
  [/(^|\.)amazon\.[a-z.]+$/, 'Prime Video'],
  [/(^|\.)disneyplus\.com$/, 'Disney+'],
  [/(^|\.)hotstar\.com$/, 'Disney+ Hotstar'],
  [/(^|\.)hulu\.com$/, 'Hulu'],
  [/(^|\.)(max|hbomax)\.com$/, 'Max'],
  [/^tv\.apple\.com$/, 'Apple TV+'],
  [/(^|\.)peacocktv\.com$/, 'Peacock'],
  [/(^|\.)paramountplus\.com$/, 'Paramount+'],
  [/(^|\.)crunchyroll\.com$/, 'Crunchyroll'],
  [/(^|\.)twitch\.tv$/, 'Twitch'],
  [/(^|\.)vimeo\.com$/, 'Vimeo'],
  [/(^|\.)sonyliv\.com$/, 'SonyLIV'],
  [/(^|\.)zee5\.com$/, 'ZEE5'],
  [/(^|\.)jiocinema\.com$/, 'JioCinema'],
]

export function externalServiceName(host: string): string {
  const h = host.toLowerCase()
  for (const [re, name] of EXTERNAL_SERVICES) if (re.test(h)) return name
  return h.replace(/^www\./, '')
}

/**
 * Classifies a pasted watch link. YouTube and direct video files can be synchronised; everything else is an
 * "external" link that can only be opened separately (use the ready-check to press play together).
 */
export function parseWatchSource(input: string): WatchParseResult {
  const raw = input.trim()
  if (!raw || raw.length > 2000 || /\s/.test(raw)) return { ok: false, error: 'Paste a full link, e.g. https://youtu.be/… or https://example.com/movie.mp4' }
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return { ok: false, error: 'That does not look like a valid link.' }
  }
  if (url.protocol === 'http:') return { ok: false, error: 'Only secure https:// links are supported.' }
  if (url.protocol !== 'https:') return { ok: false, error: 'Only https:// links can be used.' }
  if (url.username || url.password) return { ok: false, error: 'Links containing a username or password are not allowed.' }
  if (!url.hostname.includes('.')) return { ok: false, error: 'That link has no valid website address.' }

  const id = extractYouTubeId(url)
  if (id) return { ok: true, value: { kind: 'youtube', url: youtubeWatchUrl(id), videoId: id } }
  const host = url.hostname.toLowerCase()
  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    return { ok: false, error: 'Could not find a YouTube video in that link (playlists are not supported).' }
  }

  const ext = url.pathname.split('.').pop()?.toLowerCase() ?? ''
  const format = DIRECT_EXT[ext]
  if (format && url.pathname.includes('.')) {
    return { ok: true, value: { kind: 'direct', url: url.toString(), format } }
  }
  const clean = new URL(url.toString())
  clean.hash = ''
  return { ok: true, value: { kind: 'external', url: clean.toString(), service: externalServiceName(host) } }
}
