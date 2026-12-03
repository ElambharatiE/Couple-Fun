import { describe, expect, it } from 'vitest'
import { parseWatchSource } from './sourceParser'

describe('parseWatchSource', () => {
  it('detects YouTube links', () => {
    expect(parseWatchSource('https://youtu.be/dQw4w9WgXcQ')).toEqual({
      ok: true,
      value: { kind: 'youtube', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', videoId: 'dQw4w9WgXcQ' },
    })
    expect(parseWatchSource('https://www.youtube.com/playlist?list=PL123').ok).toBe(false)
  })

  it('detects direct video files the <video> element can play', () => {
    expect(parseWatchSource('https://cdn.example.com/movies/a.MP4?token=1')).toMatchObject({ ok: true, value: { kind: 'direct', format: 'mp4' } })
    expect(parseWatchSource('https://cdn.example.com/a.webm')).toMatchObject({ ok: true, value: { kind: 'direct', format: 'webm' } })
    expect(parseWatchSource('https://cdn.example.com/live/index.m3u8')).toMatchObject({ ok: true, value: { kind: 'direct', format: 'hls' } })
  })

  it('classifies streaming services as external (cannot be embedded or synced)', () => {
    expect(parseWatchSource('https://www.netflix.com/title/80100172')).toMatchObject({ ok: true, value: { kind: 'external', service: 'Netflix' } })
    expect(parseWatchSource('https://www.primevideo.com/detail/abc')).toMatchObject({ value: { kind: 'external', service: 'Prime Video' } })
    expect(parseWatchSource('https://www.disneyplus.com/video/xyz')).toMatchObject({ value: { kind: 'external', service: 'Disney+' } })
    expect(parseWatchSource('https://example.org/watch/1')).toMatchObject({ value: { kind: 'external', service: 'example.org' } })
  })

  it('rejects unsafe input', () => {
    for (const bad of ['', 'javascript:alert(1)', 'http://example.com/a.mp4', 'https://u:p@example.com/a.mp4', 'two words', 'https://nodot/x.mp4']) {
      expect(parseWatchSource(bad).ok, bad).toBe(false)
    }
  })
})
