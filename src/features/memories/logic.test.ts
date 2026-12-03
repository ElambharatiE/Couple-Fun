import { describe, expect, it } from 'vitest'
import { filterMemories, groupMemoriesByMonth, moveItem, NO_FILTERS, onThisDay, planMediaLinks, type MemoryItem } from './logic'

function memory(id: string, date: string, extra: Partial<MemoryItem> = {}): MemoryItem {
  return {
    id,
    couple_id: 'c',
    created_by: 'u1',
    title: `Memory ${id}`,
    memory_date: date,
    description: null,
    location: null,
    kind: 'special',
    tagged_user_ids: [],
    drawing_id: null,
    created_at: `${date}T10:00:00Z`,
    updated_at: `${date}T10:00:00Z`,
    media: [],
    ...extra,
  }
}

describe('memory filters', () => {
  const items = [
    memory('a', '2025-06-15', { kind: 'trip', location: 'Lisbon', tagged_user_ids: ['u2'] }),
    memory('b', '2024-06-15', { description: 'Sunset by the river' }),
    memory('c', '2024-01-02', { kind: 'birthday', tagged_user_ids: ['u1', 'u2'] }),
  ]

  it('combines year, kind, tag and text filters', () => {
    expect(filterMemories(items, NO_FILTERS)).toHaveLength(3)
    expect(filterMemories(items, { ...NO_FILTERS, year: '2024' }).map((m) => m.id)).toEqual(['b', 'c'])
    expect(filterMemories(items, { ...NO_FILTERS, kind: 'trip' }).map((m) => m.id)).toEqual(['a'])
    expect(filterMemories(items, { ...NO_FILTERS, tagged: 'u1' }).map((m) => m.id)).toEqual(['c'])
    expect(filterMemories(items, { ...NO_FILTERS, query: ' LISBON ' }).map((m) => m.id)).toEqual(['a'])
    expect(filterMemories(items, { ...NO_FILTERS, query: 'river', year: '2025' })).toEqual([])
  })

  it('groups newest first by month', () => {
    const groups = groupMemoriesByMonth(items)
    expect(groups.map((g) => g.key)).toEqual(['2025-06', '2024-06', '2024-01'])
    expect(groups[2]).toMatchObject({ year: 2024, month: 1 })
  })
})

describe('onThisDay', () => {
  const items = [
    memory('past', '2023-03-09'),
    memory('older', '2020-03-09'),
    memory('today-this-year', '2026-03-09'),
    memory('other-day', '2023-03-10'),
    memory('leap', '2024-02-29'),
  ]

  it('returns earlier years on the same month/day, nearest year first', () => {
    expect(onThisDay(items, '2026-03-09').map((x) => [x.memory.id, x.yearsAgo])).toEqual([
      ['past', 3],
      ['older', 6],
    ])
  })

  it('shows Feb 29 memories on Feb 28 in common years and on Feb 29 in leap years', () => {
    expect(onThisDay(items, '2027-02-28').map((x) => x.memory.id)).toEqual(['leap'])
    expect(onThisDay(items, '2028-02-28').map((x) => x.memory.id)).toEqual([])
    expect(onThisDay(items, '2028-02-29').map((x) => x.memory.id)).toEqual(['leap'])
    expect(onThisDay(items, '2032-02-29').map((x) => x.memory.id)).toEqual(['leap'])
  })
})

describe('planMediaLinks', () => {
  it('adds new media, removes dropped media and re-inserts moved media', () => {
    const existing = [
      { media_id: 'a', position: 0 },
      { media_id: 'b', position: 1 },
      { media_id: 'c', position: 2 },
    ]
    const plan = planMediaLinks(existing, ['c', 'a', 'new'])
    expect(plan.remove.sort()).toEqual(['a', 'b', 'c'])
    expect(plan.add).toEqual([
      { media_id: 'c', position: 0 },
      { media_id: 'a', position: 1 },
      { media_id: 'new', position: 2 },
    ])
  })

  it('leaves untouched links alone', () => {
    expect(planMediaLinks([{ media_id: 'a', position: 0 }], ['a'])).toEqual({ remove: [], add: [] })
    expect(planMediaLinks([{ media_id: 'a', position: 0 }, { media_id: 'b', position: 1 }], ['a'])).toEqual({ remove: ['b'], add: [] })
  })
})

describe('moveItem', () => {
  it('moves within bounds and ignores out-of-range moves', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3])
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
    expect(moveItem([1, 2, 3], 2, 3)).toEqual([1, 2, 3])
  })
})
