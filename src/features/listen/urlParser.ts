export type ListenProvider = 'youtube' | 'spotify' | 'apple_music' | 'link'

export interface ParsedMediaUrl {
  /** Value stored in `playlist_items.provider` (SoundCloud and everything else is `link`). */
  provider: ListenProvider
  /** Human friendly service name for the UI. */
  providerLabel: string
  /** Canonical https URL stored in `external_url`. */
  url: string
  externalId: string | null
  kind: 'video' | 'track' | 'album' | 'playlist' | 'episode' | 'show' | 'artist' | 'other'
  /** True only where this build can really synchronise playback (YouTube). */
  syncable: boolean
}

export type ParseResult = { ok: true; value: ParsedMediaUrl } | { ok: false; error: string }

const YT_ID = /^[A-Za-z0-9_-]{11}$/
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/
const SPOTIFY_KINDS = ['track', 'album', 'playlist', 'episode', 'show', 'artist'] as const

const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'])
const SOUNDCLOUD_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com'])
const APPLE_HOSTS = new Set(['music.apple.com', 'embed.music.apple.com', 'itunes.apple.com'])

export function youtubeWatchUrl(id: string): string {
  return `https://www.youtube.com/watch?v=${id}`
}

/** Extracts a YouTube video id from any common URL form, or null. Playlist-only links return null. */
export function extractYouTubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase()
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const id = url.pathname.split('/')[1] ?? ''
    return YT_ID.test(id) ? id : null
  }
  if (!YT_HOSTS.has(host)) return null
  const v = url.searchParams.get('v')
  if (v && YT_ID.test(v)) return v
  const [, kind, id] = url.pathname.split('/')
  if (['embed', 'shorts', 'live', 'v'].includes(kind) && YT_ID.test(id ?? '')) return id
  return null
}

function toUrl(input: string): URL | null {
  const raw = input.trim()
  if (!raw || raw.length > 2000 || /\s/.test(raw)) return null
  const spotifyUri = /^spotify:(track|album|playlist|episode|show|artist):([A-Za-z0-9]{22})$/.exec(raw)
  if (spotifyUri) return new URL(`https://open.spotify.com/${spotifyUri[1]}/${spotifyUri[2]}`)
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`
  try {
    return new URL(withScheme)
  } catch {
    return null
  }
}

function prettyHost(host: string): string {
  return host.replace(/^www\./, '')
}

/**
 * Detects the music provider of a pasted link and extracts ids. Pure, no network.
 * Only `https` links are accepted because `playlist_items.external_url` must start with `https://`.
 */
export function parseMediaUrl(input: string): ParseResult {
  const url = toUrl(input)
  if (!url) return { ok: false, error: 'That does not look like a link. Paste the full address, e.g. https://youtu.be/…' }
  if (url.protocol === 'http:') return { ok: false, error: 'Only secure https:// links are supported.' }
  if (url.protocol !== 'https:') return { ok: false, error: 'Only https:// links can be added.' }
  if (url.username || url.password) return { ok: false, error: 'Links containing a username or password are not allowed.' }
  const host = url.hostname.toLowerCase()
  if (!host.includes('.')) return { ok: false, error: 'That link has no valid website address.' }

  if (YT_HOSTS.has(host) || host === 'youtu.be' || host === 'www.youtu.be') {
    const id = extractYouTubeId(url)
    if (!id) {
      const playlistOnly = url.searchParams.has('list') && !url.searchParams.has('v')
      return {
        ok: false,
        error: playlistOnly
          ? 'That is a YouTube playlist link. Paste a link to a single video instead.'
          : 'Could not find a YouTube video in that link.',
      }
    }
    return { ok: true, value: { provider: 'youtube', providerLabel: 'YouTube', url: youtubeWatchUrl(id), externalId: id, kind: 'video', syncable: true } }
  }

  if (host === 'open.spotify.com' || host === 'play.spotify.com' || host === 'spotify.link') {
    const segments = url.pathname.split('/').filter(Boolean).filter((s) => !/^intl-[a-z-]+$/i.test(s) && s !== 'embed')
    const [kind, id] = segments
    if (host !== 'spotify.link' && (!SPOTIFY_KINDS.includes(kind as (typeof SPOTIFY_KINDS)[number]) || !SPOTIFY_ID.test(id ?? ''))) {
      return { ok: false, error: 'Could not recognise that Spotify link. Share a track, album, playlist or episode link.' }
    }
    const canonical = host === 'spotify.link' ? `https://spotify.link${url.pathname}` : `https://open.spotify.com/${kind}/${id}`
    return {
      ok: true,
      value: {
        provider: 'spotify',
        providerLabel: 'Spotify',
        url: canonical,
        externalId: host === 'spotify.link' ? null : id,
        kind: host === 'spotify.link' ? 'other' : (kind as (typeof SPOTIFY_KINDS)[number]),
        syncable: false,
      },
    }
  }

  if (APPLE_HOSTS.has(host)) {
    const segments = url.pathname.split('/').filter(Boolean)
    const trackId = url.searchParams.get('i')
    const kindSegment = segments.find((s) => ['album', 'song', 'playlist', 'artist', 'music-video'].includes(s))
    const last = segments[segments.length - 1] ?? ''
    const externalId = trackId && /^\d+$/.test(trackId) ? trackId : /^(\d+|pl\.[A-Za-z0-9]+)$/.test(last) ? last : null
    const kind: ParsedMediaUrl['kind'] =
      trackId || kindSegment === 'song' ? 'track' : kindSegment === 'album' ? 'album' : kindSegment === 'playlist' ? 'playlist' : kindSegment === 'artist' ? 'artist' : 'other'
    const clean = new URL(url.toString())
    clean.hash = ''
    clean.search = trackId ? `?i=${trackId}` : ''
    return { ok: true, value: { provider: 'apple_music', providerLabel: 'Apple Music', url: clean.toString(), externalId, kind, syncable: false } }
  }

  if (SOUNDCLOUD_HOSTS.has(host)) {
    const path = url.pathname.replace(/^\/+|\/+$/g, '')
    return {
      ok: true,
      value: { provider: 'link', providerLabel: 'SoundCloud', url: `https://${host.replace(/^m\./, '')}${url.pathname}`, externalId: path || null, kind: 'track', syncable: false },
    }
  }

  const clean = new URL(url.toString())
  clean.hash = ''
  return { ok: true, value: { provider: 'link', providerLabel: prettyHost(host), url: clean.toString(), externalId: null, kind: 'other', syncable: false } }
}

/** Parses a YouTube oEmbed JSON body into a title/author pair, or null when unusable. */
export function parseOEmbed(json: unknown): { title: string; author: string | null } | null {
  if (typeof json !== 'object' || json === null) return null
  const { title, author_name: author } = json as { title?: unknown; author_name?: unknown }
  if (typeof title !== 'string' || !title.trim()) return null
  return { title: title.trim().slice(0, 160), author: typeof author === 'string' && author.trim() ? author.trim().slice(0, 160) : null }
}

export function oEmbedUrl(videoUrl: string): string {
  return `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`
}
