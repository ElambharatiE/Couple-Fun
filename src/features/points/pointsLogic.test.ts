import { describe, expect, it } from 'vitest'
import { filterLedger, formatSigned, levelProgressText, reasonInfo, REASON_INFO, totalsOf } from './pointsLogic'
import { dateInTimezone, formatCountdown, msUntilNextDay, weekdayOf } from './timezone'

describe('ledger reason labels', () => {
  it('maps every reason allowed by the database constraint to a friendly label', () => {
    const dbReasons = [
      'daily_challenge', 'special_challenge', 'game', 'quiz', 'memory', 'journal',
      'mediator_agreement', 'reward_redemption', 'streak_bonus', 'achievement',
    ]
    for (const reason of dbReasons) {
      expect(REASON_INFO[reason]).toBeDefined()
      expect(reasonInfo(reason).label).not.toMatch(/_/)
    }
  })

  it('prettifies unknown reasons instead of showing raw codes', () => {
    expect(reasonInfo('future_bonus').label).toBe('Future bonus')
  })
})

describe('ledger filters and totals', () => {
  const rows = [{ amount: 10 }, { amount: -25 }, { amount: 5 }]
  it('filters earned/spent', () => {
    expect(filterLedger(rows, 'earned')).toHaveLength(2)
    expect(filterLedger(rows, 'spent')).toEqual([{ amount: -25 }])
    expect(filterLedger(rows, 'all')).toHaveLength(3)
  })
  it('totals and formats signed amounts', () => {
    expect(totalsOf(rows)).toEqual({ earned: 15, spent: 25 })
    expect(formatSigned(1250)).toBe('+1,250')
    expect(formatSigned(-25)).toBe('−25')
  })
  it('describes level progress', () => {
    expect(levelProgressText(120, { name: 'Soulmates', min: 300 })).toBe('120 / 300 — 180 to Soulmates')
    expect(levelProgressText(5000, null)).toMatch(/Top level/)
  })
})

describe('couple-timezone clock helpers', () => {
  it('resolves the calendar date in a timezone', () => {
    const t = new Date('2026-03-10T20:00:00Z')
    expect(dateInTimezone(t, 'UTC')).toBe('2026-03-10')
    expect(dateInTimezone(t, 'Asia/Tokyo')).toBe('2026-03-11')
    expect(dateInTimezone(t, 'America/Los_Angeles')).toBe('2026-03-10')
    expect(dateInTimezone(t, 'Not/AZone')).toBe('2026-03-10')
  })

  it('counts down to the next midnight in that timezone', () => {
    const t = new Date('2026-03-10T20:00:00Z')
    expect(msUntilNextDay(t, 'UTC')).toBe(4 * 3600_000)
    // Tokyo is UTC+9 → 05:00 local, 19h to go.
    expect(msUntilNextDay(t, 'Asia/Tokyo')).toBe(19 * 3600_000)
    expect(msUntilNextDay(new Date('2026-03-10T23:59:59Z'), 'UTC')).toBe(1000)
    expect(msUntilNextDay(new Date('2026-03-10T00:00:00Z'), 'UTC')).toBe(24 * 3600_000)
  })

  it('formats countdowns and weekdays', () => {
    expect(formatCountdown(3_723_000)).toBe('01:02:03')
    expect(formatCountdown(-5)).toBe('00:00:00')
    expect(weekdayOf('2026-03-08')).toBe(0)
    expect(weekdayOf('2026-03-10')).toBe(2)
  })
})
