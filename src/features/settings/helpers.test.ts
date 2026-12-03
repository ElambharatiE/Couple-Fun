import { describe, expect, it } from 'vitest'
import type { CalendarEventsRow, JournalEntriesRow, MessagesRow, WishlistItemsRow } from '@/types/database'
import {
  buildExport, collectPages, dateOfBirthError, exportFilename, friendlySettingsError, futureDateError, parseTab, passwordStrength,
  prefsToToggles, timezoneOptions, togglesToPrefs, NOTIFICATION_PREF_OPTIONS,
} from './helpers'

describe('parseTab', () => {
  it('prefers ?tab= over the hash and falls back to profile', () => {
    expect(parseTab('?tab=privacy', '#security')).toBe('privacy')
    expect(parseTab('', '#Security')).toBe('security')
    expect(parseTab('?tab=nope', '')).toBe('profile')
    expect(parseTab('', '')).toBe('profile')
  })
})

describe('passwordStrength', () => {
  it('rejects short passwords', () => {
    expect(passwordStrength('abc12').score).toBe(0)
  })
  it('rates common or repetitive passwords as weak', () => {
    expect(passwordStrength('password123').label).toBe('Weak')
    expect(passwordStrength('aaaaaaaaaaaa').label).toBe('Weak')
  })
  it('rewards length and variety', () => {
    expect(passwordStrength('Tr@in-Rose-Window-42').label).toBe('Strong')
    expect(passwordStrength('Tr@in-Rose-Window-42').hints).toHaveLength(0)
    expect(passwordStrength('violetsky').score).toBeLessThan(passwordStrength('Violet#Sky2026!').score)
  })
})

describe('dateOfBirthError (mirrors the 13-120 database rule)', () => {
  const today = new Date(2026, 5, 15)
  it('accepts exactly 13 years old and rejects younger', () => {
    expect(dateOfBirthError('2013-06-15', today)).toBeNull()
    expect(dateOfBirthError('2013-06-16', today)).toMatch(/at least 13/)
  })
  it('rejects ages over 120 and garbage', () => {
    expect(dateOfBirthError('1906-06-15', today)).toBeNull()
    expect(dateOfBirthError('1906-06-14', today)).toMatch(/120/)
    expect(dateOfBirthError('31/12/1990', today)).toMatch(/valid/)
  })
  it('treats empty as unset', () => {
    expect(dateOfBirthError('', today)).toBeNull()
  })
})

describe('futureDateError', () => {
  it('allows today and tomorrow (server tolerance) but not later', () => {
    const today = new Date(2026, 5, 15)
    expect(futureDateError('2026-06-16', today)).toBeNull()
    expect(futureDateError('2026-06-17', today)).not.toBeNull()
  })
})

describe('friendlySettingsError', () => {
  it('translates database exceptions', () => {
    expect(friendlySettingsError('invalid_date_of_birth')).toMatch(/13/)
    expect(friendlySettingsError('duplicate key value violates unique constraint "profiles_username_key"')).toMatch(/taken/)
    expect(friendlySettingsError('something else')).toBe('something else')
  })
})

describe('timezoneOptions', () => {
  it('always includes UTC and the current zone', () => {
    const opts = timezoneOptions(['Europe/Paris'], 'Asia/Kolkata')
    expect(opts).toEqual(['Asia/Kolkata', 'Europe/Paris', 'UTC'])
  })
})

describe('notification preferences mapping', () => {
  it('uses exactly the notification type keys the SQL helper reads', () => {
    const sqlTypes = [
      'new_message', 'partner_online', 'new_challenge', 'challenge_completed', 'reward_request', 'reward_update', 'wishlist_update',
      'upcoming_anniversary', 'memory_reminder', 'game_invitation', 'ai_agreement', 'achievement', 'partner_connected', 'system',
    ]
    for (const o of NOTIFICATION_PREF_OPTIONS) expect(sqlTypes).toContain(o.key)
  })
  it('treats missing keys as on and only explicit false as off', () => {
    const t = prefsToToggles({ new_message: false, system: 'false', achievement: true })
    expect(t.new_message).toBe(false)
    expect(t.system).toBe(false)
    expect(t.achievement).toBe(true)
    expect(t.wishlist_update).toBe(true)
    expect(prefsToToggles(null).new_message).toBe(true)
    expect(prefsToToggles([]).new_message).toBe(true)
  })
  it('stores only disabled types and preserves unrelated keys', () => {
    const next = togglesToPrefs({ new_message: false, other: 'keep', achievement: false }, { new_message: true, achievement: false, system: false })
    expect(next).toEqual({ other: 'keep', achievement: false, system: false })
  })
})

describe('buildExport', () => {
  const me = 'u-me'
  const partner = 'u-partner'
  const msg = (over: Partial<MessagesRow>): MessagesRow => ({
    id: 'm', couple_id: 'c', sender_id: me, kind: 'text', body: 'hi', media_id: null, gif_url: null, reply_to_id: null,
    edited_at: null, deleted_at: null, read_at: null, created_at: '2026-01-01T00:00:00Z', ...over,
  })
  const journal = (over: Partial<JournalEntriesRow>): JournalEntriesRow => ({
    id: 'j', couple_id: 'c', author_id: me, title: null, body: 'dear diary', mood: null, entry_date: '2026-01-01', tags: [],
    visibility: 'private', created_at: '', updated_at: '', ...over,
  })
  const wish = (over: Partial<WishlistItemsRow>): WishlistItemsRow => ({
    id: 'w', couple_id: 'c', owner_id: me, name: 'Book', image_url: null, link_url: null, price: null, currency: 'USD', priority: 1,
    notes: null, occasion: 'any', visibility: 'shared', created_at: '', updated_at: '', ...over,
  })
  const event: CalendarEventsRow = {
    id: 'e', couple_id: 'c', created_by: me, title: 'Date', event_date: '2026-02-14', kind: 'date', description: null, location: null,
    recurs_yearly: false, remind_days_before: 1, system_key: null, created_at: '', updated_at: '',
  }

  const data = buildExport({
    exportedAt: new Date('2026-03-01T10:00:00Z'),
    userId: me,
    email: 'me@example.com',
    profile: null,
    privateProfile: null,
    couple: null,
    blocks: [{ blocker_id: me, blocked_id: partner, created_at: '' }],
    messages: [msg({}), msg({ id: 'm2', sender_id: partner, body: 'secret', deleted_at: '2026-01-02T00:00:00Z' })],
    memories: [],
    journalEntries: [journal({}), journal({ id: 'j2', author_id: partner, body: 'partner diary' })],
    wishlistItems: [wish({}), wish({ id: 'w2', owner_id: partner })],
    calendarEvents: [event],
  })

  it('exports only own journal entries and wishlist items', () => {
    expect(data.journal_entries.map((j) => j.id)).toEqual(['j'])
    expect(data.wishlist_items.map((w) => w.id)).toEqual(['w'])
    expect(data.counts).toMatchObject({ messages: 2, journal_entries: 1, wishlist_items: 1, calendar_events: 1 })
  })
  it('redacts deleted messages and flags own messages', () => {
    expect(data.messages[0].sent_by_me).toBe(true)
    expect(data.messages[1].body).toBeNull()
    expect(data.messages[1].sent_by_me).toBe(false)
  })
  it('contains no secrets or couple ids and is valid JSON', () => {
    const text = JSON.stringify({ ...data, notes: [] })
    expect(text).not.toMatch(/couple_id|password|token/)
    expect(data.blocked_user_ids).toEqual([partner])
    expect(exportFilename(new Date(2026, 2, 1))).toBe('true-lover-export-2026-03-01.json')
  })
})

describe('collectPages', () => {
  it('keeps fetching until a short page arrives', async () => {
    const calls: [number, number][] = []
    const rows = await collectPages(async (from, to) => {
      calls.push([from, to])
      return from >= 4 ? [from] : [from, from + 1]
    }, 2)
    expect(calls).toEqual([[0, 1], [2, 3], [4, 5]])
    expect(rows).toEqual([0, 1, 2, 3, 4])
  })
})
