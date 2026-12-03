import { format } from 'date-fns'

/**
 * Date-only helpers. Postgres DATE columns arrive as plain 'yyyy-MM-dd' strings and must never be
 * routed through `new Date(string)` (which parses as UTC and shifts the day in western timezones).
 * Everything here works on integer day numbers computed with Date.UTC.
 */
export type Ymd = string

export interface YmdParts {
  year: number
  month: number
  day: number
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MS_PER_DAY = 86_400_000

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

/** `month` is 1-12. */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

export function parseYmd(value: string): YmdParts | null {
  const m = YMD_RE.exec(value)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null
  return { year, month, day }
}

export function isValidYmd(value: string): boolean {
  return parseYmd(value) !== null
}

export function toYmd(year: number, month: number, day: number): Ymd {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function mustParse(value: string): YmdParts {
  const parts = parseYmd(value)
  if (!parts) throw new Error(`Invalid date: ${value}`)
  return parts
}

/** Days since 1970-01-01 (timezone independent). */
export function toDayNumber(value: Ymd): number {
  const { year, month, day } = mustParse(value)
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY)
}

export function fromDayNumber(n: number): Ymd {
  const d = new Date(n * MS_PER_DAY)
  return toYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

export function addDays(value: Ymd, days: number): Ymd {
  return fromDayNumber(toDayNumber(value) + days)
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function diffDays(from: Ymd, to: Ymd): number {
  return toDayNumber(to) - toDayNumber(from)
}

/** Adds months, clamping the day (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(value: Ymd, months: number): Ymd {
  const { year, month, day } = mustParse(value)
  const index = year * 12 + (month - 1) + months
  const y = Math.floor(index / 12)
  const m = (index % 12 + 12) % 12 + 1
  return toYmd(y, m, Math.min(day, daysInMonth(y, m)))
}

export function compareYmd(a: Ymd, b: Ymd): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(value: Ymd): number {
  return new Date(toDayNumber(value) * MS_PER_DAY).getUTCDay()
}

export function ymdFromLocalDate(date: Date): Ymd {
  return toYmd(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

/** Today's calendar date in an IANA timezone (falls back to the device timezone when invalid). */
export function todayInTimezone(timeZone?: string | null, now: Date = new Date()): Ymd {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now)
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
    return toYmd(get('year'), get('month'), get('day'))
  } catch {
    return ymdFromLocalDate(now)
  }
}

/** Formats a date-only value without any timezone conversion. */
export function formatYmd(value: Ymd, pattern = 'MMM d, yyyy'): string {
  const { year, month, day } = mustParse(value)
  return format(new Date(year, month - 1, day), pattern)
}

export interface MonthCell {
  date: Ymd
  inMonth: boolean
}

/** Weeks (rows of 7) covering the month; `weekStartsOn` 0 = Sunday, 1 = Monday. */
export function buildMonthGrid(year: number, month: number, weekStartsOn: 0 | 1 = 0): MonthCell[][] {
  const first = toYmd(year, month, 1)
  const offset = (weekdayOf(first) - weekStartsOn + 7) % 7
  const total = daysInMonth(year, month)
  const weeks = Math.ceil((offset + total) / 7)
  const start = addDays(first, -offset)
  const prefix = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = addDays(start, w * 7 + d)
      return { date, inMonth: date.startsWith(prefix) }
    }),
  )
}

export function monthKey(value: Ymd): string {
  return value.slice(0, 7)
}
