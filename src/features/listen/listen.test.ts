import { describe, expect, it } from 'vitest'
import { oEmbedUrl, parseMediaUrl, parseOEmbed, type ParsedMediaUrl } from './urlParser'
import { moveItem, nextItemId, nextPosition, positionUpdates, previousItemId } from './playlistOps'
import {
  detectSeek, DRIFT_PLAYING_MS, EchoGuard, formatClock, isNewer, nextTimestamp, normalizeInitialState, parseHeartbeat,
  parseSyncState, planHeartbeat, planSync, STALE_PLAYING_MS, targetPositionMs, type SyncState,
} from './syncCore'

function ok(input: string): ParsedMediaUrl {
  const r = parseMediaUrl(input)
  if (!r.ok) throw new Error(`expected ok for ${input}: ${r.error}`)
  return r.value
}

describe('parseMediaUrl', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ&t=43s'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc'],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ'],
    ['youtube.com/live/dQw4w9WgXcQ'],
  ])('extracts the YouTube id from %s', (input) => {
    const v = ok(input)
    expect(v).toMatchObject({ provider: 'youtube', externalId: 'dQw4w9WgXcQ', syncable: true, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
  })

  it('explains playlist-only and broken YouTube links', () => {
    const playlist = parseMediaUrl('https://www.youtube.com/playlist?list=PL1234567890')
    expect(playlist.ok).toBe(false)
    if (!playlist.ok) expect(playlist.error).toMatch(/playlist/i)
    expect(parseMediaUrl('https://www.youtube.com/watch?v=short').ok).toBe(false)
  })

  it('detects Spotify links and URIs and normalises them', () => {
    const id = '4uLU6hMCjMI75M1A2tKUQC'
    expect(ok(`https://open.spotify.com/track/${id}?si=xyz`)).toMatchObject({ provider: 'spotify', externalId: id, kind: 'track', url: `https://open.spotify.com/track/${id}`, syncable: false })
    expect(ok(`https://open.spotify.com/intl-de/album/${id}`)).toMatchObject({ provider: 'spotify', kind: 'album', externalId: id })
    expect(ok(`spotify:playlist:${id}`)).toMatchObject({ provider: 'spotify', kind: 'playlist', url: `https://open.spotify.com/playlist/${id}` })
    expect(parseMediaUrl('https://open.spotify.com/track/nope').ok).toBe(false)
  })

  it('detects Apple Music links with track ids', () => {
    const v = ok('https://music.apple.com/us/album/some-album/1450695723?i=1450695739&uo=4#x')
    expect(v).toMatchObject({ provider: 'apple_music', externalId: '1450695739', kind: 'track', url: 'https://music.apple.com/us/album/some-album/1450695723?i=1450695739' })
    expect(ok('https://music.apple.com/us/playlist/chill/pl.abc123')).toMatchObject({ provider: 'apple_music', kind: 'playlist', externalId: 'pl.abc123' })
  })

  it('maps SoundCloud and unknown sites to the schema provider "link"', () => {
    expect(ok('https://soundcloud.com/artist/track')).toMatchObject({ provider: 'link', providerLabel: 'SoundCloud', externalId: 'artist/track' })
    expect(ok('https://www.example.com/song')).toMatchObject({ provider: 'link', providerLabel: 'example.com', syncable: false })
  })

  it('rejects unsafe or unusable input', () => {
    for (const bad of ['', '   ', 'javascript:alert(1)', 'http://youtu.be/dQw4w9WgXcQ', 'data:text/html,hi', 'https://user:pw@example.com/a', 'not a url', 'https://localhost/x', 'ftp://example.com/a']) {
      expect(parseMediaUrl(bad).ok, bad).toBe(false)
    }
  })

  it('builds oEmbed urls and parses oEmbed bodies defensively', () => {
    expect(oEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ&format=json',
    )
    expect(parseOEmbed({ title: ' Song ', author_name: 'Artist' })).toEqual({ title: 'Song', author: 'Artist' })
    expect(parseOEmbed({ title: '   ' })).toBeNull()
    expect(parseOEmbed(null)).toBeNull()
    expect(parseOEmbed({ title: 'x'.repeat(500) })?.title).toHaveLength(160)
  })
})

describe('playlist ordering', () => {
  const items = [0, 1, 2, 3].map((i) => ({ id: `i${i}`, position: i }))

  it('moves items and clamps targets', () => {
    expect(moveItem(items, 3, 0).map((i) => i.id)).toEqual(['i3', 'i0', 'i1', 'i2'])
    expect(moveItem(items, 0, 99).map((i) => i.id)).toEqual(['i1', 'i2', 'i3', 'i0'])
    expect(moveItem(items, 9, 0)).toEqual(items)
  })

  it('only updates positions that changed', () => {
    const after = moveItem(items, 1, 0)
    expect(positionUpdates(items, after)).toEqual([
      { id: 'i1', position: 0 },
      { id: 'i0', position: 1 },
    ])
  })

  it('computes next/previous queue entries and the append position', () => {
    expect(nextItemId(items, 'i1')).toBe('i2')
    expect(nextItemId(items, 'i3')).toBeNull()
    expect(nextItemId(items, null)).toBe('i0')
    expect(nextItemId(items, 'gone')).toBe('i0')
    expect(previousItemId(items, 'i0')).toBeNull()
    expect(previousItemId(items, 'i2')).toBe('i1')
    expect(nextPosition(items)).toBe(4)
    expect(nextPosition([])).toBe(0)
  })
})

describe('sync core', () => {
  const base: SyncState = { scope: 'a', isPlaying: true, positionMs: 10_000, updatedAtMs: 1_000_000, updatedBy: 'u1' }

  it('projects the playhead from state and elapsed time', () => {
    expect(targetPositionMs(base, 1_003_000)).toBe(13_000)
    expect(targetPositionMs({ ...base, isPlaying: false }, 1_003_000)).toBe(10_000)
    expect(targetPositionMs(base, 1_003_000, 12_000)).toBe(12_000)
    expect(targetPositionMs(base, 999_000)).toBe(10_000) // clocks slightly behind never rewind
  })

  it('last writer wins with a deterministic tie-break', () => {
    expect(isNewer({ updatedAtMs: 2, updatedBy: 'a' }, { updatedAtMs: 1, updatedBy: 'z' })).toBe(true)
    expect(isNewer({ updatedAtMs: 1, updatedBy: 'a' }, { updatedAtMs: 2, updatedBy: 'z' })).toBe(false)
    expect(isNewer({ updatedAtMs: 5, updatedBy: 'b' }, { updatedAtMs: 5, updatedBy: 'a' })).toBe(true)
    expect(isNewer({ updatedAtMs: 5, updatedBy: 'a' }, { updatedAtMs: 5, updatedBy: 'a' })).toBe(false)
    expect(isNewer({ updatedAtMs: 1, updatedBy: 'a' }, null)).toBe(true)
    expect(nextTimestamp(100, { updatedAtMs: 500 })).toBe(501)
    expect(nextTimestamp(900, { updatedAtMs: 500 })).toBe(900)
  })

  it('plans seek + play for a follower that is behind, and ignores drift below the threshold', () => {
    const now = 1_005_000 // target = 15s
    expect(planSync({ desired: base, nowMs: now, local: { positionMs: 5_000, isPlaying: false } })).toEqual([{ type: 'seek', toMs: 15_000 }, { type: 'play' }])
    expect(planSync({ desired: base, nowMs: now, local: { positionMs: 15_000 - DRIFT_PLAYING_MS + 100, isPlaying: true } })).toEqual([])
    expect(planSync({ desired: base, nowMs: now, local: { positionMs: 15_000 - DRIFT_PLAYING_MS - 100, isPlaying: true } })).toEqual([{ type: 'seek', toMs: 15_000 }])
    const paused = { ...base, isPlaying: false }
    expect(planSync({ desired: paused, nowMs: now, local: { positionMs: 10_300, isPlaying: true } })).toEqual([{ type: 'pause' }])
    expect(planSync({ desired: paused, nowMs: now, local: { positionMs: 12_000, isPlaying: false } })).toEqual([{ type: 'seek', toMs: 10_000 }])
  })

  it('corrects drift from a leader heartbeat without using clocks', () => {
    const hb = { scope: 'a', isPlaying: true, positionMs: 60_000, sentAtMs: 1, by: 'u1' }
    expect(planHeartbeat(hb, { positionMs: 60_000, isPlaying: true })).toEqual([])
    expect(planHeartbeat(hb, { positionMs: 57_000, isPlaying: true })).toEqual([{ type: 'seek', toMs: 60_150 }])
    expect(planHeartbeat({ ...hb, isPlaying: false }, { positionMs: 60_000, isPlaying: true })).toEqual([{ type: 'pause' }])
  })

  it('does not trust an old "playing" row on load, but a live partner state can still override it', () => {
    const stale = normalizeInitialState(base, base.updatedAtMs + STALE_PLAYING_MS + 1)
    expect(stale.isPlaying).toBe(false)
    expect(isNewer(base, stale)).toBe(true)
    expect(normalizeInitialState(base, base.updatedAtMs + 1000).isPlaying).toBe(true)
  })

  it('detects user seeks but not natural playback or buffering', () => {
    expect(detectSeek(null, { positionMs: 5000, atMs: 1000 }, true)).toBe(false)
    expect(detectSeek({ positionMs: 5000, atMs: 0 }, { positionMs: 5500, atMs: 500 }, true)).toBe(false)
    expect(detectSeek({ positionMs: 5000, atMs: 0 }, { positionMs: 20_000, atMs: 500 }, true)).toBe(true)
    expect(detectSeek({ positionMs: 5000, atMs: 0 }, { positionMs: 1000, atMs: 500 }, false)).toBe(true)
    expect(detectSeek({ positionMs: 5000, atMs: 0 }, { positionMs: 5000, atMs: 5000 }, false)).toBe(false)
  })

  it('echo guard suppresses events briefly after our own command', () => {
    const g = new EchoGuard()
    expect(g.isActive(0)).toBe(false)
    g.arm(1000, 500)
    expect(g.isActive(1400)).toBe(true)
    expect(g.isActive(1500)).toBe(false)
  })

  it('validates broadcast payloads and formats clocks', () => {
    expect(parseSyncState({ scope: null, isPlaying: true, positionMs: 1, updatedAtMs: 2, updatedBy: 'u' })).not.toBeNull()
    expect(parseSyncState({ scope: 1, isPlaying: true, positionMs: 1, updatedAtMs: 2, updatedBy: 'u' })).toBeNull()
    expect(parseSyncState({ scope: 'a', isPlaying: 'yes', positionMs: 1, updatedAtMs: 2, updatedBy: 'u' })).toBeNull()
    expect(parseSyncState({ scope: 'a', isPlaying: true, positionMs: -5, updatedAtMs: 2, updatedBy: 'u' })).toBeNull()
    expect(parseHeartbeat({ scope: 'a', isPlaying: true, positionMs: 1, sentAtMs: 2, by: 'u' })).not.toBeNull()
    expect(parseHeartbeat({})).toBeNull()
    expect(formatClock(65_000)).toBe('1:05')
    expect(formatClock(3_725_000)).toBe('1:02:05')
    expect(formatClock(-5)).toBe('0:00')
  })
})
