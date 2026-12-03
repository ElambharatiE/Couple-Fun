import { parseMediaUrl } from './urlParser'
import type { PlaylistItem } from '@/api/listen'

/** YouTube video id of a queue item, or null for link-only providers. */
export function youtubeIdOf(item: Pick<PlaylistItem, 'provider' | 'external_id' | 'external_url'>): string | null {
  if (item.provider !== 'youtube') return null
  if (item.external_id && /^[A-Za-z0-9_-]{11}$/.test(item.external_id)) return item.external_id
  const parsed = parseMediaUrl(item.external_url)
  return parsed.ok && parsed.value.provider === 'youtube' ? parsed.value.externalId : null
}

export function providerLabelOf(item: Pick<PlaylistItem, 'provider' | 'external_url'>): string {
  switch (item.provider) {
    case 'youtube':
      return 'YouTube'
    case 'spotify':
      return 'Spotify'
    case 'apple_music':
      return 'Apple Music'
    default: {
      const parsed = parseMediaUrl(item.external_url)
      return parsed.ok ? parsed.value.providerLabel : 'Link'
    }
  }
}
