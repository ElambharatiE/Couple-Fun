import { describe, expect, it } from 'vitest'
import { daysBetween, isOnThisDay, nextOccurrence, relativeDays, todayIn } from './dates'

describe('dashboard date helpers', () => {
  it('computes whole-day differences across month and leap boundaries', () => {
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(2)
    expect(daysBetween('2025-01-01', '2025-01-01')).toBe(0)
  })

  it('rolls yearly events forward and drops past one-offs', () => {
    expect(nextOccurrence('2020-06-10', true, '2026-06-09')).toBe('2026-06-10')
    expect(nextOccurrence('2020-06-10', true, '2026-06-11')).toBe('2027-06-10')
    expect(nextOccurrence('2020-06-10', false, '2026-06-11')).toBeNull()
    expect(nextOccurrence('2026-07-01', false, '2026-06-11')).toBe('2026-07-01')
  })

  it('moves Feb 29 anniversaries to Feb 28 in non-leap years', () => {
    expect(nextOccurrence('2020-02-29', true, '2027-01-01')).toBe('2027-02-28')
    expect(nextOccurrence('2020-02-29', true, '2028-01-01')).toBe('2028-02-29')
  })

  it('matches On This Day only for earlier years', () => {
    expect(isOnThisDay('2023-06-10', '2026-06-10')).toBe(true)
    expect(isOnThisDay('2026-06-10', '2026-06-10')).toBe(false)
    expect(isOnThisDay('2023-06-11', '2026-06-10')).toBe(false)
  })

  it('respects timezones and labels', () => {
    const now = new Date('2026-06-10T23:30:00Z')
    expect(todayIn('Asia/Tokyo', now)).toBe('2026-06-11')
    expect(todayIn('America/Los_Angeles', now)).toBe('2026-06-10')
    expect(relativeDays(0)).toBe('Today')
    expect(relativeDays(5)).toBe('In 5 days')
  })
})
