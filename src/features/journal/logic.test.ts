import { describe, expect, it } from 'vitest'
import { allTags, dayLabel, excerpt, filterEntries, groupByDay, NO_JOURNAL_FILTERS, parseTags, visibleEntries, type JournalEntry } from './logic'

function entry(id: string, extra: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id,
    couple_id: 'c',
    author_id: 'me',
    title: null,
    body: `Body of ${id}`,
    mood: null,
    entry_date: '2026-12-01',
    tags: [],
    visibility: 'shared',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    media: [],
    ...extra,
  }
}

describe('journal visibility', () => {
  it("never shows the partner's private entries, even if the server sent them", () => {
    const list = [
      entry('mine-private', { visibility: 'private' }),
      entry('partner-private', { author_id: 'partner', visibility: 'private' }),
      entry('partner-shared', { author_id: 'partner' }),
    ]
    expect(visibleEntries(list, 'me').map((e) => e.id)).toEqual(['mine-private', 'partner-shared'])
  })
})

describe('journal filters', () => {
  const list = [
    entry('a', { title: 'Beach day', tags: ['trip', 'summer'], mood: 'happy' }),
    entry('b', { author_id: 'partner', body: 'Grateful for you', mood: 'grateful' }),
    entry('c', { visibility: 'private', tags: ['trip'], mood: 'sad' }),
  ]

  it('filters by scope, mood, tag and text', () => {
    const f = NO_JOURNAL_FILTERS
    expect(filterEntries(list, { ...f, scope: 'mine' }, 'me').map((e) => e.id)).toEqual(['a', 'c'])
    expect(filterEntries(list, { ...f, scope: 'partner' }, 'me').map((e) => e.id)).toEqual(['b'])
    expect(filterEntries(list, { ...f, scope: 'private' }, 'me').map((e) => e.id)).toEqual(['c'])
    expect(filterEntries(list, { ...f, mood: 'grateful' }, 'me').map((e) => e.id)).toEqual(['b'])
    expect(filterEntries(list, { ...f, tag: 'trip' }, 'me').map((e) => e.id)).toEqual(['a', 'c'])
    expect(filterEntries(list, { ...f, query: 'SUMMER' }, 'me').map((e) => e.id)).toEqual(['a'])
    expect(filterEntries(list, { ...f, query: 'beach', tag: 'trip', mood: 'sad' }, 'me')).toEqual([])
  })

  it('lists tags by popularity', () => {
    expect(allTags(list)).toEqual(['trip', 'summer'])
  })
})

describe('grouping and labels', () => {
  it('groups by day, newest first', () => {
    const groups = groupByDay([
      entry('old', { entry_date: '2026-11-30' }),
      entry('new-1', { created_at: '2026-12-02T08:00:00Z', entry_date: '2026-12-02' }),
      entry('new-2', { created_at: '2026-12-02T09:00:00Z', entry_date: '2026-12-02' }),
    ])
    expect(groups.map((g) => [g.date, g.items.map((i) => i.id)])).toEqual([
      ['2026-12-02', ['new-2', 'new-1']],
      ['2026-11-30', ['old']],
    ])
  })

  it('labels today and yesterday only', () => {
    expect(dayLabel('2026-03-01', '2026-03-01')).toBe('Today')
    expect(dayLabel('2026-02-28', '2026-03-01')).toBe('Yesterday')
    expect(dayLabel('2026-02-27', '2026-03-01')).toBeNull()
  })
})

describe('tags and excerpts', () => {
  it('normalises tags', () => {
    expect(parseTags('Date, #Trip  trip big-news,, ')).toEqual(['date', 'trip', 'big-news'])
    expect(parseTags('')).toEqual([])
  })

  it('shortens long bodies on one line', () => {
    expect(excerpt('a\n\n b')).toBe('a b')
    expect(excerpt('x'.repeat(300), 10)).toBe('xxxxxxxxx…')
  })
})
