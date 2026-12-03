import { describe, expect, it } from 'vitest'
import { addDays, addMonths, buildMonthGrid, diffDays, formatYmd, parseYmd, todayInTimezone, weekdayOf } from './dates'
import {
  countdownLabel,
  daysTogether,
  expandOccurrences,
  nextDayMilestone,
  nextOccurrence,
  occurrenceInYear,
  occurrencesBetween,
  ordinal,
  relationshipDuration,
  upcomingOccurrences,
} from './recurrence'

describe('date-only helpers', () => {
  it('validates real calendar dates', () => {
    expect(parseYmd('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 })
    expect(parseYmd('2023-02-29')).toBeNull()
    expect(parseYmd('2023-13-01')).toBeNull()
    expect(parseYmd('2023-1-1')).toBeNull()
  })

  it('does math across month, year and leap boundaries without timezone drift', () => {
    expect(addDays('2023-12-31', 1)).toBe('2024-01-01')
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29')
    expect(addDays('2023-02-28', 1)).toBe('2023-03-01')
    expect(diffDays('2024-01-01', '2025-01-01')).toBe(366)
    expect(diffDays('2025-03-09', '2025-03-10')).toBe(1) // US DST change day
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')
    expect(addMonths('2023-01-31', 1)).toBe('2023-02-28')
    expect(addMonths('2024-11-15', 3)).toBe('2025-02-15')
    expect(addMonths('2024-03-15', -4)).toBe('2023-11-15')
  })

  it('computes the weekday and formats without shifting the day', () => {
    expect(weekdayOf('2026-12-03')).toBe(4)
    expect(formatYmd('2026-01-01', 'yyyy-MM-dd EEE')).toBe('2026-01-01 Thu')
  })

  it('reads "today" in the requested timezone', () => {
    const instant = new Date('2026-06-15T23:30:00Z')
    expect(todayInTimezone('UTC', instant)).toBe('2026-06-15')
    expect(todayInTimezone('Asia/Kolkata', instant)).toBe('2026-06-16')
    expect(todayInTimezone('Pacific/Honolulu', instant)).toBe('2026-06-15')
    expect(todayInTimezone('Not/AZone', instant)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('builds month grids aligned to the week start', () => {
    const grid = buildMonthGrid(2026, 2, 0) // Feb 2026 starts on a Sunday and has 28 days
    expect(grid).toHaveLength(4)
    expect(grid[0][0]).toEqual({ date: '2026-02-01', inMonth: true })
    const monday = buildMonthGrid(2026, 2, 1)
    expect(monday[0][0]).toEqual({ date: '2026-01-26', inMonth: false })
    expect(monday.flat().every((c) => weekdayOf(c.date) === (monday.flat().indexOf(c) + 1) % 7)).toBe(true)
    expect(buildMonthGrid(2026, 8, 0)).toHaveLength(6)
  })
})

describe('yearly recurrence', () => {
  it('moves Feb 29 to Feb 28 in common years and keeps it in leap years', () => {
    expect(occurrenceInYear('2024-02-29', true, 2025)).toBe('2025-02-28')
    expect(occurrenceInYear('2024-02-29', true, 2028)).toBe('2028-02-29')
    expect(occurrenceInYear('2024-02-29', true, 2023)).toBeNull()
    expect(occurrenceInYear('2024-02-29', false, 2025)).toBeNull()
  })

  it('finds the next occurrence including today', () => {
    const anniversary = { event_date: '2020-06-15', recurs_yearly: true }
    expect(nextOccurrence(anniversary, '2026-06-15')).toBe('2026-06-15')
    expect(nextOccurrence(anniversary, '2026-06-16')).toBe('2027-06-15')
    expect(nextOccurrence(anniversary, '2019-01-01')).toBe('2020-06-15')
    expect(nextOccurrence({ event_date: '2024-02-29', recurs_yearly: true }, '2026-03-01')).toBe('2027-02-28')
    expect(nextOccurrence({ event_date: '2024-02-29', recurs_yearly: true }, '2027-03-01')).toBe('2028-02-29')
    expect(nextOccurrence({ event_date: '2026-01-01', recurs_yearly: false }, '2026-01-02')).toBeNull()
  })

  it('expands occurrences across a range and across the year end', () => {
    const birthday = { event_date: '2000-01-05', recurs_yearly: true }
    expect(occurrencesBetween(birthday, '2025-12-20', '2027-01-10')).toEqual(['2026-01-05', '2027-01-05'])
    expect(occurrencesBetween(birthday, '2026-01-06', '2026-12-31')).toEqual([])
  })

  it('sorts upcoming events and reports the anniversary number', () => {
    const events = [
      { id: 'a', title: 'Trip', event_date: '2026-12-20', recurs_yearly: false },
      { id: 'b', title: 'Anniversary', event_date: '2021-12-10', recurs_yearly: true },
      { id: 'c', title: 'Old', event_date: '2020-01-01', recurs_yearly: false },
    ]
    const upcoming = upcomingOccurrences(events, '2026-12-03', 5)
    expect(upcoming.map((o) => [o.event.id, o.date, o.daysUntil, o.years])).toEqual([
      ['b', '2026-12-10', 7, 5],
      ['a', '2026-12-20', 17, 0],
    ])
    expect(upcomingOccurrences(events, '2026-12-03', 1)).toHaveLength(1)
    expect(expandOccurrences(events, '2026-12-01', '2026-12-31').map((o) => o.event.id)).toEqual(['b', 'a'])
  })
})

describe('countdowns and days together', () => {
  it('labels countdowns', () => {
    expect(countdownLabel(0)).toBe('Today')
    expect(countdownLabel(1)).toBe('Tomorrow')
    expect(countdownLabel(12)).toBe('In 12 days')
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th'])
  })

  it('counts days together and ignores future or missing dates', () => {
    expect(daysTogether('2026-12-03', '2026-12-03')).toBe(0)
    expect(daysTogether('2025-12-03', '2026-12-03')).toBe(365)
    expect(daysTogether('2024-02-29', '2026-12-03')).toBe(1008)
    expect(daysTogether('2027-01-01', '2026-12-03')).toBeNull()
    expect(daysTogether(null, '2026-12-03')).toBeNull()
  })

  it('breaks the duration into years, months and days', () => {
    expect(relationshipDuration('2024-02-29', '2026-12-03')).toEqual({ years: 2, months: 9, days: 4 })
    expect(relationshipDuration('2025-01-31', '2025-03-01')).toEqual({ years: 0, months: 1, days: 1 })
    expect(relationshipDuration('2026-12-03', '2026-12-03')).toEqual({ years: 0, months: 0, days: 0 })
    expect(relationshipDuration('2027-01-01', '2026-12-03')).toBeNull()
  })

  it('finds the next day milestone and its date', () => {
    expect(nextDayMilestone('2026-01-01', 90)).toEqual({ days: 100, date: '2026-04-11', remaining: 10 })
    expect(nextDayMilestone('2026-01-01', 100)?.days).toBe(200)
    expect(nextDayMilestone('2000-01-01', 6000)?.days).toBe(7000)
  })
})
