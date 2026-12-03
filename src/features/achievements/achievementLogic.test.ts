import { describe, expect, it } from 'vitest'
import { achievementProgress, EMPTY_STATS, isFreshUnlock, splitAchievements } from './achievementLogic'

describe('achievement progress', () => {
  it('measures count-based achievements and caps at the target', () => {
    const stats = { ...EMPTY_STATS, gamesCompleted: 2, memories: 14, longestStreak: 12 }
    expect(achievementProgress('game_night', stats)).toMatchObject({ current: 2, target: 3, percent: 67, label: '2 of 3 games' })
    expect(achievementProgress('memory_makers', stats)).toMatchObject({ current: 10, percent: 100 })
    expect(achievementProgress('streak_7', stats)?.percent).toBe(100)
    expect(achievementProgress('streak_30', stats)).toMatchObject({ current: 12, target: 30, percent: 40 })
  })

  it('returns null for unknown achievements', () => {
    expect(achievementProgress('brand_new', EMPTY_STATS)).toBeNull()
  })
})

describe('fresh unlock detection', () => {
  const opened = Date.parse('2026-03-10T10:00:00Z')
  it('ignores rows older than page load and ones already seen', () => {
    expect(isFreshUnlock('2026-03-09T10:00:00Z', opened, new Set(), 'a')).toBe(false)
    expect(isFreshUnlock('2026-03-10T10:05:00Z', opened, new Set(), 'a')).toBe(true)
    expect(isFreshUnlock('2026-03-10T10:05:00Z', opened, new Set(['a']), 'a')).toBe(false)
    expect(isFreshUnlock('garbage', opened, new Set(), 'a')).toBe(false)
  })
})

describe('splitAchievements', () => {
  it('orders by sort_order and separates unlocked', () => {
    const all = [{ slug: 'b', sort_order: 2 }, { slug: 'a', sort_order: 1 }, { slug: 'c', sort_order: 3 }]
    const out = splitAchievements(all, new Map([['b', '2026-01-01']]))
    expect(out.unlocked.map((x) => x.slug)).toEqual(['b'])
    expect(out.locked.map((x) => x.slug)).toEqual(['a', 'c'])
  })
})
