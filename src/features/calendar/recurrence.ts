import { addDays, addMonths, daysInMonth, diffDays, fromDayNumber, parseYmd, toDayNumber, toYmd, type Ymd } from './dates'

export interface RecurringLike {
  event_date: string
  recurs_yearly: boolean
}

export interface Occurrence<T extends RecurringLike> {
  event: T
  date: Ymd
  /** Days between `today` and the occurrence (0 = today). Only set by upcomingOccurrences. */
  daysUntil: number
  /** For yearly events: how many years after the original date (0 = the original). */
  years: number
}

/**
 * The occurrence of an event in a given year. Yearly events never occur before their original
 * year. A Feb 29 date falls on Feb 28 in non-leap years (same as Postgres `date + interval '1 year'`).
 */
export function occurrenceInYear(eventDate: Ymd, recursYearly: boolean, year: number): Ymd | null {
  const base = parseYmd(eventDate)
  if (!base) return null
  if (!recursYearly) return year === base.year ? eventDate : null
  if (year < base.year) return null
  return toYmd(year, base.month, Math.min(base.day, daysInMonth(year, base.month)))
}

/** First occurrence on or after `from`, or null for a one-off event in the past. */
export function nextOccurrence(event: RecurringLike, from: Ymd): Ymd | null {
  const base = parseYmd(event.event_date)
  const start = parseYmd(from)
  if (!base || !start) return null
  if (!event.recurs_yearly) return event.event_date >= from ? event.event_date : null
  const thisYear = occurrenceInYear(event.event_date, true, Math.max(start.year, base.year))
  if (thisYear && thisYear >= from) return thisYear
  return occurrenceInYear(event.event_date, true, Math.max(start.year, base.year) + 1)
}

/** All occurrences within [start, end] (inclusive). */
export function occurrencesBetween(event: RecurringLike, start: Ymd, end: Ymd): Ymd[] {
  const s = parseYmd(start)
  const e = parseYmd(end)
  if (!s || !e || start > end) return []
  if (!event.recurs_yearly) return event.event_date >= start && event.event_date <= end ? [event.event_date] : []
  const out: Ymd[] = []
  for (let year = s.year; year <= e.year; year++) {
    const date = occurrenceInYear(event.event_date, true, year)
    if (date && date >= start && date <= end) out.push(date)
  }
  return out
}

function yearsBetween(original: Ymd, occurrence: Ymd): number {
  return Number(occurrence.slice(0, 4)) - Number(original.slice(0, 4))
}

/** Expands events into dated occurrences within [start, end], sorted by date then title. */
export function expandOccurrences<T extends RecurringLike & { title?: string }>(
  events: readonly T[],
  start: Ymd,
  end: Ymd,
  today?: Ymd,
): Occurrence<T>[] {
  const out: Occurrence<T>[] = []
  for (const event of events) {
    for (const date of occurrencesBetween(event, start, end)) {
      out.push({ event, date, daysUntil: today ? diffDays(today, date) : 0, years: yearsBetween(event.event_date, date) })
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.event.title ?? '').localeCompare(b.event.title ?? ''))
}

/** Upcoming occurrences from `today` (inclusive) within `horizonDays`, capped to `limit`. */
export function upcomingOccurrences<T extends RecurringLike & { title?: string }>(
  events: readonly T[],
  today: Ymd,
  limit: number,
  horizonDays = 366,
): Occurrence<T>[] {
  return expandOccurrences(events, today, addDays(today, horizonDays), today).slice(0, Math.max(0, limit))
}

/** 1 -> "1st", 12 -> "12th", 23 -> "23rd". */
export function ordinal(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}

export function countdownLabel(daysUntil: number): string {
  if (daysUntil === 0) return 'Today'
  if (daysUntil === 1) return 'Tomorrow'
  if (daysUntil < 0) return `${-daysUntil} day${daysUntil === -1 ? '' : 's'} ago`
  return `In ${daysUntil} days`
}

/** Days together, counting from the start date (0 on the day itself). Null when not set or in the future. */
export function daysTogether(startDate: string | null | undefined, today: Ymd): number | null {
  if (!startDate || !parseYmd(startDate)) return null
  const days = diffDays(startDate, today)
  return days < 0 ? null : days
}

export interface Duration {
  years: number
  months: number
  days: number
}

export function relationshipDuration(startDate: Ymd, today: Ymd): Duration | null {
  const s = parseYmd(startDate)
  const t = parseYmd(today)
  if (!s || !t || startDate > today) return null
  let months = (t.year - s.year) * 12 + (t.month - s.month)
  if (addMonths(startDate, months) > today) months -= 1
  const days = diffDays(addMonths(startDate, months), today)
  return { years: Math.floor(months / 12), months: months % 12, days }
}

const MILESTONES = [100, 200, 300, 365, 500, 730, 1000, 1500, 2000, 2500, 3000, 3650, 5000]

/** The next "days together" milestone strictly after `days`, with the calendar date it lands on. */
export function nextDayMilestone(startDate: Ymd, days: number): { days: number; date: Ymd; remaining: number } | null {
  if (!parseYmd(startDate)) return null
  const next = MILESTONES.find((m) => m > days) ?? (Math.floor(days / 1000) + 1) * 1000
  const date = fromDayNumber(toDayNumber(startDate) + next)
  return { days: next, date, remaining: next - days }
}
