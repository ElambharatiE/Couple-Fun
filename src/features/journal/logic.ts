import type { Row } from '@/types/database'
import { addDays, type Ymd } from '@/features/calendar/dates'

export type JournalEntry = Row<'journal_entries'> & { media: Row<'media'>[] }

export type JournalScope = 'all' | 'mine' | 'partner' | 'private'

export interface JournalFilters {
  query: string
  mood: string // 'all' or a mood value
  tag: string // 'all' or a tag
  scope: JournalScope
}

export const NO_JOURNAL_FILTERS: JournalFilters = { query: '', mood: 'all', tag: 'all', scope: 'all' }

/**
 * Mirrors the journal_select RLS policy: shared entries, plus your own private ones. The database
 * already enforces this; filtering again means a partner's private entry can never render.
 */
export function visibleEntries<T extends { author_id: string; visibility: string }>(entries: readonly T[], userId: string): T[] {
  return entries.filter((e) => e.visibility === 'shared' || e.author_id === userId)
}

export function filterEntries(entries: readonly JournalEntry[], f: JournalFilters, userId: string): JournalEntry[] {
  const q = f.query.trim().toLowerCase()
  return entries.filter((e) => {
    if (f.scope === 'mine' && e.author_id !== userId) return false
    if (f.scope === 'partner' && e.author_id === userId) return false
    if (f.scope === 'private' && e.visibility !== 'private') return false
    if (f.mood !== 'all' && e.mood !== f.mood) return false
    if (f.tag !== 'all' && !e.tags.includes(f.tag)) return false
    if (q && ![e.title, e.body, e.tags.join(' ')].some((s) => s?.toLowerCase().includes(q))) return false
    return true
  })
}

export function allTags(entries: readonly JournalEntry[]): string[] {
  const counts = new Map<string, number>()
  for (const e of entries) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t)
}

export interface DayGroup {
  date: Ymd
  items: JournalEntry[]
}

/** Newest day first; entries within a day newest first. */
export function groupByDay(entries: readonly JournalEntry[]): DayGroup[] {
  const sorted = [...entries].sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at))
  const groups: DayGroup[] = []
  for (const e of sorted) {
    const last = groups[groups.length - 1]
    if (last?.date === e.entry_date) last.items.push(e)
    else groups.push({ date: e.entry_date, items: [e] })
  }
  return groups
}

export function dayLabel(date: Ymd, today: Ymd): 'Today' | 'Yesterday' | null {
  if (date === today) return 'Today'
  if (date === addDays(today, -1)) return 'Yesterday'
  return null
}

export const MAX_TAGS = 10
export const MAX_TAG_LENGTH = 30

/** "date night, #Trip  big-news" -> ['date', 'night', 'trip', 'big-news'] — lowercase, de-duplicated. */
export function parseTags(input: string): string[] {
  const seen = new Set<string>()
  for (const raw of input.split(/[,\s]+/)) {
    const tag = raw.replace(/^#+/, '').trim().toLowerCase()
    if (tag) seen.add(tag)
  }
  return [...seen]
}

export function excerpt(body: string, max = 180): string {
  const clean = body.replace(/\s+/g, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`
}
