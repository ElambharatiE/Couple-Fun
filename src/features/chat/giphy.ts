import { z } from 'zod'
import { env } from '@/lib/env'

export interface GifResult {
  id: string
  title: string
  /** Small preview for the grid. */
  previewUrl: string
  /** URL sent in the message (must satisfy the DB's https check). */
  url: string
}

const imageSchema = z.object({ url: z.string().optional() })
const giphySchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      title: z.string().optional().default(''),
      images: z.object({ fixed_height_small: imageSchema.optional(), fixed_height: imageSchema.optional(), downsized: imageSchema.optional() }),
    }),
  ),
})

/** Parses a Giphy API payload into the results we can safely render and send (https only). */
export function parseGiphyResponse(payload: unknown): GifResult[] {
  const parsed = giphySchema.safeParse(payload)
  if (!parsed.success) return []
  const out: GifResult[] = []
  for (const g of parsed.data.data) {
    const url = g.images.fixed_height?.url ?? g.images.downsized?.url
    const previewUrl = g.images.fixed_height_small?.url ?? url
    if (!url || !previewUrl || !url.startsWith('https://') || !previewUrl.startsWith('https://')) continue
    out.push({ id: g.id, title: g.title, previewUrl, url })
  }
  return out
}

export const giphyEnabled = (): boolean => Boolean(env.giphyKey)

export async function searchGifs(query: string, signal?: AbortSignal): Promise<GifResult[]> {
  const q = query.trim()
  const endpoint = q ? 'search' : 'trending'
  const params = new URLSearchParams({ api_key: env.giphyKey, limit: '24', rating: 'pg-13', bundle: 'messaging_non_clips' })
  if (q) params.set('q', q)
  const res = await fetch(`https://api.giphy.com/v1/gifs/${endpoint}?${params.toString()}`, { signal })
  if (!res.ok) throw new Error(res.status === 429 ? 'Giphy is rate limiting requests. Try again shortly.' : 'Could not load GIFs.')
  return parseGiphyResponse(await res.json())
}
