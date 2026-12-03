import type { Row } from '@/types/database'
import { daysInMonth, parseYmd, type Ymd } from '@/features/calendar/dates'

export type MemoryItem = Row<'memories'> & { media: Row<'media'>[] }

export interface MemoryFilters {
  year: string // 'all' or a four digit year
  kind: string // 'all' or a memory kind
  tagged: string // 'all' or a user id
  query: string
}

export const NO_FILTERS: MemoryFilters = { year: 'all', kind: 'all', tagged: 'all', query: '' }

export function hasActiveFilters(f: MemoryFilters): boolean {
  return f.year !== 'all' || f.kind !== 'all' || f.tagged !== 'all' || f.query.trim() !== ''
}

export function filterMemories(items: readonly MemoryItem[], f: MemoryFilters): MemoryItem[] {
  const q = f.query.trim().toLowerCase()
  return items.filter((m) => {
    if (f.year !== 'all' && !m.memory_date.startsWith(f.year)) return false
    if (f.kind !== 'all' && m.kind !== f.kind) return false
    if (f.tagged !== 'all' && !m.tagged_user_ids.includes(f.tagged)) return false
    if (q && ![m.title, m.description, m.location].some((s) => s?.toLowerCase().includes(q))) return false
    return true
  })
}

export function memoryYears(items: readonly MemoryItem[]): string[] {
  return [...new Set(items.map((m) => m.memory_date.slice(0, 4)))].sort().reverse()
}

export interface MemoryGroup {
  key: string // yyyy-MM
  year: number
  month: number
  items: MemoryItem[]
}

/** Newest first; within a month, by date then creation time. */
export function groupMemoriesByMonth(items: readonly MemoryItem[]): MemoryGroup[] {
  const sorted = [...items].sort((a, b) => b.memory_date.localeCompare(a.memory_date) || b.created_at.localeCompare(a.created_at))
  const groups: MemoryGroup[] = []
  for (const m of sorted) {
    const key = m.memory_date.slice(0, 7)
    const last = groups[groups.length - 1]
    if (last?.key === key) last.items.push(m)
    else groups.push({ key, year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)), items: [m] })
  }
  return groups
}

export interface OnThisDayItem {
  memory: MemoryItem
  yearsAgo: number
}

/** Memories from earlier years that fall on today's month/day (Feb 29 memories show on Feb 28 in common years). */
export function onThisDay(items: readonly MemoryItem[], today: Ymd): OnThisDayItem[] {
  const t = parseYmd(today)
  if (!t) return []
  const out: OnThisDayItem[] = []
  for (const memory of items) {
    const d = parseYmd(memory.memory_date)
    if (!d || d.year >= t.year) continue
    const day = Math.min(d.day, daysInMonth(t.year, d.month))
    if (d.month === t.month && day === t.day) out.push({ memory, yearsAgo: t.year - d.year })
  }
  return out.sort((a, b) => a.yearsAgo - b.yearsAgo)
}

export interface MediaLinkPlan {
  remove: string[]
  add: { media_id: string; position: number }[]
}

/**
 * Works out which memory_media rows to delete/insert so the links match `finalIds` (in order).
 * Rows cannot be updated by clients, so a changed position is a delete + insert.
 */
export function planMediaLinks(existing: readonly { media_id: string; position: number }[], finalIds: readonly string[]): MediaLinkPlan {
  const current = new Map(existing.map((l) => [l.media_id, l.position]))
  const remove: string[] = []
  const add: MediaLinkPlan['add'] = []
  for (const id of current.keys()) if (!finalIds.includes(id)) remove.push(id)
  finalIds.forEach((id, position) => {
    const prev = current.get(id)
    if (prev === undefined) add.push({ media_id: id, position })
    else if (prev !== position) {
      remove.push(id)
      add.push({ media_id: id, position })
    }
  })
  return { remove, add }
}

export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return [...list]
  const copy = [...list]
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}
