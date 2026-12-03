import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import { fetchPrivateProfile, fetchProfile } from './profile'
import { collectPages } from '@/features/settings/helpers'
import type { ExportInput } from '@/features/settings/helpers'
import type {
  CalendarEventsRow, CouplesRow, JournalEntriesRow, MemoriesRow, MessagesRow, UserBlocksRow, WishlistItemsRow,
} from '@/types/database'

type SharedTable = 'messages' | 'memories' | 'calendar_events' | 'journal_entries' | 'wishlist_items'

/** Pages through a couple-scoped table. RLS already limits rows to what the signed-in user may read. */
async function fetchAll<T>(table: SharedTable, coupleId: string, ownerColumn?: { column: string; value: string }): Promise<T[]> {
  return collectPages<T>(async (from, to) => {
    let query = getSupabase().from(table).select('*').eq('couple_id', coupleId)
    if (ownerColumn) query = query.eq(ownerColumn.column, ownerColumn.value)
    const res = await query.order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to)
    return (unwrap(res) ?? []) as T[]
  })
}

/** Collects everything the export needs. Journal entries and wishlist items are limited to the user's own. */
export async function gatherExportData(params: {
  userId: string
  email: string | null
  couple: CouplesRow | null
}): Promise<ExportInput> {
  const { userId, email, couple } = params
  const supabase = getSupabase()
  const coupleId = couple?.id ?? null
  const [profile, privateProfile, blocksRes, messages, memories, events, journal, wishlist] = await Promise.all([
    fetchProfile(userId),
    fetchPrivateProfile(userId),
    supabase.from('user_blocks').select('*').eq('blocker_id', userId),
    coupleId ? fetchAll<MessagesRow>('messages', coupleId) : Promise.resolve([] as MessagesRow[]),
    coupleId ? fetchAll<MemoriesRow>('memories', coupleId) : Promise.resolve([] as MemoriesRow[]),
    coupleId ? fetchAll<CalendarEventsRow>('calendar_events', coupleId) : Promise.resolve([] as CalendarEventsRow[]),
    coupleId ? fetchAll<JournalEntriesRow>('journal_entries', coupleId, { column: 'author_id', value: userId }) : Promise.resolve([] as JournalEntriesRow[]),
    coupleId ? fetchAll<WishlistItemsRow>('wishlist_items', coupleId, { column: 'owner_id', value: userId }) : Promise.resolve([] as WishlistItemsRow[]),
  ])
  return {
    exportedAt: new Date(),
    userId,
    email,
    profile,
    privateProfile,
    couple,
    blocks: (unwrap(blocksRes) ?? []) as UserBlocksRow[],
    messages,
    memories,
    calendarEvents: events,
    journalEntries: journal,
    wishlistItems: wishlist,
  }
}

/** Best-effort cleanup of the previous avatar file after a replace/remove. Never throws. */
export async function removeAvatarFile(path: string | null | undefined): Promise<void> {
  if (!path) return
  try {
    await getSupabase().storage.from('avatars').remove([path])
  } catch {
    // The profile already points at the new avatar; an orphaned file is harmless and private.
  }
}

export class DeleteAccountUnavailableError extends Error {
  constructor() {
    super('Account deletion is not available right now: the delete-account service has not been deployed on this server. Nothing was deleted. Please contact support.')
    this.name = 'DeleteAccountUnavailableError'
  }
}

interface FunctionsErrorLike {
  name?: string
  message?: string
  context?: { status?: number; json?: () => Promise<unknown> }
}

async function readFunctionError(error: FunctionsErrorLike): Promise<string | null> {
  try {
    const body = (await error.context?.json?.()) as { error?: unknown; message?: unknown } | undefined
    if (typeof body?.error === 'string') return body.error
    if (typeof body?.message === 'string') return body.message
  } catch {
    // Response body was not JSON.
  }
  return null
}

/**
 * Permanently deletes the signed-in account through the `delete-account` Edge Function (service role,
 * server side). The caller signs out locally afterwards.
 */
export async function deleteAccount(): Promise<void> {
  const functions = (getSupabase() as { functions?: { invoke?: unknown } }).functions
  if (!functions || typeof functions.invoke !== 'function') throw new DeleteAccountUnavailableError()
  const { error } = await getSupabase().functions.invoke('delete-account', { body: { confirm: 'DELETE' } })
  if (!error) return
  const err = error as FunctionsErrorLike
  const status = err.context?.status
  if (status === 404 || err.name === 'FunctionsFetchError') throw new DeleteAccountUnavailableError()
  const detail = await readFunctionError(err)
  throw new Error(detail ?? err.message ?? 'Could not delete your account. Nothing was changed.')
}
