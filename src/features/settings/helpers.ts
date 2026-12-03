import { format, subYears } from 'date-fns'
import type { Json, CalendarEventsRow, CouplesRow, JournalEntriesRow, MemoriesRow, MessagesRow, ProfilePrivateRow, ProfilesRow, UserBlocksRow, WishlistItemsRow } from '@/types/database'

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
export const SETTINGS_TABS = ['profile', 'relationship', 'appearance', 'privacy', 'notifications', 'security', 'data'] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

/** Reads the active tab from `?tab=` first, then from the URL hash. Unknown values fall back to "profile". */
export function parseTab(search: string, hash: string): SettingsTab {
  const fromQuery = new URLSearchParams(search).get('tab')
  const candidate = (fromQuery ?? hash.replace(/^#/, '')).toLowerCase()
  return (SETTINGS_TABS as readonly string[]).includes(candidate) ? (candidate as SettingsTab) : 'profile'
}

// ---------------------------------------------------------------------------
// Password strength (client-side hint only; Supabase enforces the real policy)
// ---------------------------------------------------------------------------
export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4
  label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong'
  hints: string[]
}

const COMMON_PASSWORDS = ['password', '12345678', 'qwertyui', 'iloveyou', 'letmein', 'welcome', 'abc12345', 'truelover']

export function passwordStrength(password: string): PasswordStrength {
  const hints: string[] = []
  if (password.length < 8) {
    return { score: 0, label: 'Too short', hints: ['Use at least 8 characters.'] }
  }
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length
  let points = 0
  if (password.length >= 8) points += 1
  if (password.length >= 12) points += 1
  if (password.length >= 16) points += 1
  if (classes >= 3) points += 1
  if (classes === 4) points += 1
  if (new Set(password).size < Math.ceil(password.length / 3)) points -= 1
  if (COMMON_PASSWORDS.some((c) => password.toLowerCase().includes(c))) points = Math.min(points, 1)
  if (/^(.)\1+$/.test(password) || /^(?:0123|1234|2345|abcd|qwer)/i.test(password)) points = Math.min(points, 1)

  if (password.length < 12) hints.push('A longer passphrase (12+ characters) is much harder to guess.')
  if (classes < 3) hints.push('Mix upper and lower case letters, numbers and symbols.')
  if (points <= 1) hints.push('Avoid common words and simple patterns.')

  const score = Math.max(1, Math.min(4, points)) as 1 | 2 | 3 | 4
  const label = (['Weak', 'Weak', 'Fair', 'Good', 'Strong'] as const)[score]
  return { score, label, hints }
}

// ---------------------------------------------------------------------------
// Profile validation and friendly database errors
// ---------------------------------------------------------------------------
export const USERNAME_PATTERN = /^[a-z0-9_.]{3,24}$/
export const PHONE_PATTERN = /^\+?[0-9 ()-]{6,20}$/
export const MIN_AGE_YEARS = 13
export const MAX_AGE_YEARS = 120

/** Mirrors the profile_private trigger: age must be between 13 and 120 years. Returns an error string or null. */
export function dateOfBirthError(value: string, today: Date = new Date()): string | null {
  if (!value) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(`${value}T00:00:00`).getTime())) return 'Enter a valid date.'
  if (value > format(subYears(today, MIN_AGE_YEARS), 'yyyy-MM-dd')) return `You must be at least ${MIN_AGE_YEARS} years old to use True Lover.`
  if (value < format(subYears(today, MAX_AGE_YEARS), 'yyyy-MM-dd')) return `Please enter a date of birth within the last ${MAX_AGE_YEARS} years.`
  return null
}

/** The server rejects start dates more than a day in the future. */
export function futureDateError(value: string, today: Date = new Date()): string | null {
  if (!value) return null
  const limit = new Date(today)
  limit.setDate(limit.getDate() + 1)
  return value > format(limit, 'yyyy-MM-dd') ? 'This date cannot be in the future.' : null
}

const PROFILE_ERRORS: [RegExp, string][] = [
  [/invalid_date_of_birth/i, `Date of birth must make you between ${MIN_AGE_YEARS} and ${MAX_AGE_YEARS} years old.`],
  [/profiles_username_key|duplicate key.*username|username.*(taken|exists)/i, 'That username is already taken.'],
  [/profiles_username_check|username.*check/i, 'Usernames are 3–24 characters: lowercase letters, numbers, underscores and dots.'],
  [/profile_private_phone_check|phone.*check/i, 'That phone number does not look right. Use digits, spaces, + ( ) or -.'],
  [/profile_private_gender_check/i, 'Gender can be at most 40 characters.'],
  [/profile_private_relationship_info_check/i, 'Relationship info can be at most 280 characters.'],
  [/invalid_date/i, 'This date cannot be in the future.'],
  [/invalid_photo_path/i, 'That photo could not be used. Please upload it again.'],
  [/not_connected/i, 'You need to be connected with your partner for this.'],
  [/confirmation_required/i, 'Please type the confirmation word exactly.'],
]

export function friendlySettingsError(message: string): string {
  for (const [re, text] of PROFILE_ERRORS) if (re.test(message)) return text
  return message
}

export function timezoneOptions(all: readonly string[], current: string | null | undefined): string[] {
  const set = new Set(all)
  set.add('UTC')
  if (current) set.add(current)
  return [...set].sort((a, b) => a.localeCompare(b))
}

// ---------------------------------------------------------------------------
// Notification preferences (profiles.notification_prefs)
// The database helper create_notification() skips a notification when
// notification_prefs ->> <type> = 'false'; a missing key means "on".
// ---------------------------------------------------------------------------
export interface NotificationPrefOption {
  key: string
  label: string
  description: string
}

export const NOTIFICATION_PREF_OPTIONS: NotificationPrefOption[] = [
  { key: 'new_message', label: 'New messages', description: 'When your partner writes to you and you have no unread message alert.' },
  { key: 'new_challenge', label: 'Daily challenge ready', description: "When today's Love Challenge is available." },
  { key: 'challenge_completed', label: 'Challenge progress', description: 'When your partner (or both of you) completes a challenge.' },
  { key: 'reward_request', label: 'Reward requests', description: 'When your partner asks to redeem a reward.' },
  { key: 'reward_update', label: 'Reward updates', description: 'When a reward you requested is accepted, declined or completed.' },
  { key: 'wishlist_update', label: 'Wishlist updates', description: 'When your partner adds to their shared wishlist.' },
  { key: 'upcoming_anniversary', label: 'Anniversaries', description: 'Reminders for your anniversary and relationship start date.' },
  { key: 'memory_reminder', label: 'Memories & reminders', description: 'Calendar reminders and "On this day" memories.' },
  { key: 'game_invitation', label: 'Game invitations', description: 'When your partner starts a game and invites you.' },
  { key: 'ai_agreement', label: 'Mediator agreements', description: 'When you both agree on a Love Mediator solution.' },
  { key: 'achievement', label: 'Achievements', description: 'When you unlock an achievement together.' },
  { key: 'partner_connected', label: 'Partner connected', description: 'When your partner joins with your couple code.' },
  { key: 'system', label: 'Important updates', description: 'Mediator invitations and notices such as a disconnection.' },
]

function asRecord(prefs: Json | null | undefined): Record<string, Json> {
  return prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? { ...prefs } : {}
}

/** A type is on unless its pref is explicitly false (or the string 'false', which the SQL also treats as off). */
export function prefsToToggles(prefs: Json | null | undefined): Record<string, boolean> {
  const rec = asRecord(prefs)
  return Object.fromEntries(NOTIFICATION_PREF_OPTIONS.map(({ key }) => [key, rec[key] !== false && rec[key] !== 'false']))
}

/** Stores only the disabled types (as boolean false) and keeps unrelated keys intact. */
export function togglesToPrefs(existing: Json | null | undefined, toggles: Record<string, boolean>): Record<string, Json> {
  const next = asRecord(existing)
  for (const { key } of NOTIFICATION_PREF_OPTIONS) {
    if (key in toggles) {
      if (toggles[key]) delete next[key]
      else next[key] = false
    }
  }
  return next
}

// ---------------------------------------------------------------------------
// Data export
// ---------------------------------------------------------------------------
export interface ExportInput {
  exportedAt: Date
  userId: string
  email: string | null
  profile: ProfilesRow | null
  privateProfile: ProfilePrivateRow | null
  couple: CouplesRow | null
  blocks: UserBlocksRow[]
  messages: MessagesRow[]
  memories: MemoriesRow[]
  journalEntries: JournalEntriesRow[]
  wishlistItems: WishlistItemsRow[]
  calendarEvents: CalendarEventsRow[]
}

export interface DataExport {
  format: 'true-lover-export'
  version: 1
  exported_at: string
  notes: string[]
  account: { id: string; email: string | null }
  profile: ProfilesRow | null
  private_profile: ProfilePrivateRow | null
  couple: Pick<CouplesRow, 'id' | 'nickname' | 'relationship_start_date' | 'anniversary_date' | 'timezone' | 'status' | 'connected_at'> | null
  blocked_user_ids: string[]
  counts: Record<'messages' | 'memories' | 'journal_entries' | 'wishlist_items' | 'calendar_events', number>
  messages: (Omit<MessagesRow, 'couple_id'> & { sent_by_me: boolean })[]
  memories: Omit<MemoriesRow, 'couple_id'>[]
  journal_entries: Omit<JournalEntriesRow, 'couple_id'>[]
  wishlist_items: Omit<WishlistItemsRow, 'couple_id'>[]
  calendar_events: Omit<CalendarEventsRow, 'couple_id'>[]
}

function withoutCouple<T extends { couple_id: string }>(row: T): Omit<T, 'couple_id'> {
  const { couple_id: _couple, ...rest } = row
  return rest
}

/**
 * Assembles the downloadable export. Only data the user authored or owns is exported from journals and
 * wishlists (never the partner's private entries, gift claims or other people's secrets); deleted messages
 * stay redacted. The couple invite code is intentionally omitted.
 */
export function buildExport(input: ExportInput): DataExport {
  const messages = input.messages.map((m) => {
    const redacted = m.deleted_at ? { ...m, body: null, gif_url: null } : m
    return { ...withoutCouple(redacted), sent_by_me: m.sender_id === input.userId }
  })
  const journal = input.journalEntries.filter((j) => j.author_id === input.userId).map(withoutCouple)
  const wishlist = input.wishlistItems.filter((w) => w.owner_id === input.userId).map(withoutCouple)
  const memories = input.memories.map(withoutCouple)
  const events = input.calendarEvents.map(withoutCouple)
  const { couple } = input
  return {
    format: 'true-lover-export',
    version: 1,
    exported_at: input.exportedAt.toISOString(),
    notes: [
      'Contains your profile, your private details, and shared couple data you can read: messages, memories, calendar events, plus journal entries and wishlist items that you wrote or own.',
      'Photos, videos and voice notes are not included in this file.',
      'Your password and sign-in tokens are never part of an export.',
    ],
    account: { id: input.userId, email: input.email },
    profile: input.profile,
    private_profile: input.privateProfile,
    couple: couple
      ? {
          id: couple.id,
          nickname: couple.nickname,
          relationship_start_date: couple.relationship_start_date,
          anniversary_date: couple.anniversary_date,
          timezone: couple.timezone,
          status: couple.status,
          connected_at: couple.connected_at,
        }
      : null,
    blocked_user_ids: input.blocks.map((b) => b.blocked_id),
    counts: {
      messages: messages.length,
      memories: memories.length,
      journal_entries: journal.length,
      wishlist_items: wishlist.length,
      calendar_events: events.length,
    },
    messages,
    memories,
    journal_entries: journal,
    wishlist_items: wishlist,
    calendar_events: events,
  }
}

export function serializeExport(data: DataExport): string {
  return JSON.stringify(data, null, 2)
}

export function exportFilename(date: Date): string {
  return `true-lover-export-${format(date, 'yyyy-MM-dd')}.json`
}

/** Fetches every page of a range-paginated query. `fetchPage` returns up to `pageSize` rows for [from, to]. */
export async function collectPages<T>(fetchPage: (from: number, to: number) => Promise<T[]>, pageSize = 500, maxPages = 200): Promise<T[]> {
  const all: T[] = []
  for (let page = 0; page < maxPages; page += 1) {
    const rows = await fetchPage(page * pageSize, page * pageSize + pageSize - 1)
    all.push(...rows)
    if (rows.length < pageSize) break
  }
  return all
}
