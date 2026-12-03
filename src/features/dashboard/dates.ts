/** Today's date (YYYY-MM-DD) in the given IANA timezone. */
export function todayIn(timezone: string, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  } catch {
    return now.toISOString().slice(0, 10)
  }
}

function toUtcDay(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  return Math.round(toUtcDay(to) - toUtcDay(from))
}

/** Next date on/after `today` that the event falls on; yearly events roll forward. Null if a one-off event is past. */
export function nextOccurrence(eventDate: string, recursYearly: boolean, today: string): string | null {
  const date = eventDate.slice(0, 10)
  if (date >= today) return date
  if (!recursYearly) return null
  const [, m, d] = date.split('-').map(Number)
  const year = Number(today.slice(0, 4))
  for (const y of [year, year + 1]) {
    // Feb 29 falls back to Feb 28 in non-leap years.
    const day = m === 2 && d === 29 && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1 ? 28 : d
    const candidate = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    if (candidate >= today) return candidate
  }
  return null
}

/** True when `date` falls on the same month/day as `today` in an earlier year. */
export function isOnThisDay(date: string, today: string): boolean {
  return date.slice(5, 10) === today.slice(5, 10) && date.slice(0, 4) < today.slice(0, 4)
}

export function formatShortDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function relativeDays(days: number): string {
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  return `In ${days} days`
}
