/** Calendar helpers in the couple's timezone (the server resolves "today" with couple_today(), so we mirror it). */

function safeFormatter(timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-CA', { ...options, timeZone })
  } catch {
    return new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' })
  }
}

/** `YYYY-MM-DD` of `date` as seen in `timeZone`. */
export function dateInTimezone(date: Date, timeZone: string): string {
  const parts = safeFormatter(timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** Milliseconds until the next local midnight in `timeZone` (never negative, never more than 24h). */
export function msUntilNextDay(now: Date, timeZone: string): number {
  const parts = safeFormatter(timeZone, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const elapsed = (get('hour') % 24) * 3600 + get('minute') * 60 + get('second')
  return Math.max(0, 86_400_000 - elapsed * 1000 - now.getMilliseconds())
}

/** `05:07:09` style countdown. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}

/** Day of week (0 = Sunday) of a `YYYY-MM-DD` calendar date. */
export function weekdayOf(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay()
}

/** ISO timestamp far enough back that every "today" in any timezone is included. */
export function sinceForToday(now: Date): string {
  return new Date(now.getTime() - 36 * 3600 * 1000).toISOString()
}
