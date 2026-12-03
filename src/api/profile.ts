import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import type { Json, ProfilePrivateRow, ProfilesRow } from '@/types/database'

export type ProfilePatch = Partial<
  Pick<
    ProfilesRow,
    'display_name' | 'username' | 'avatar_path' | 'theme' | 'show_online_status' | 'read_receipts' | 'profile_visibility' | 'media_auto_download' | 'onboarding_completed_at'
  >
> & { notification_prefs?: Json }

export async function fetchProfile(id: string): Promise<ProfilesRow | null> {
  const res = await getSupabase().from('profiles').select('*').eq('id', id).maybeSingle()
  return unwrap(res)
}

export async function updateProfile(id: string, patch: ProfilePatch): Promise<ProfilesRow> {
  const res = await getSupabase().from('profiles').update(patch).eq('id', id).select('*').single()
  return unwrap(res)
}

export async function fetchPrivateProfile(userId: string): Promise<ProfilePrivateRow | null> {
  const res = await getSupabase().from('profile_private').select('*').eq('user_id', userId).maybeSingle()
  return unwrap(res)
}

export type PrivateProfilePatch = Partial<Pick<ProfilePrivateRow, 'phone' | 'date_of_birth' | 'gender' | 'relationship_info'>>

export async function savePrivateProfile(userId: string, patch: PrivateProfilePatch): Promise<ProfilePrivateRow> {
  const res = await getSupabase()
    .from('profile_private')
    .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' })
    .select('*')
    .single()
  return unwrap(res)
}

export async function touchPresence(): Promise<void> {
  await getSupabase().rpc('touch_presence')
}

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  const res = await getSupabase().from('user_blocks').insert({ blocker_id: blockerId, blocked_id: blockedId })
  if (res.error && !res.error.message.includes('duplicate')) throw new Error(res.error.message)
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  const res = await getSupabase().from('user_blocks').delete().eq('blocker_id', blockerId).eq('blocked_id', blockedId)
  if (res.error) throw new Error(res.error.message)
}

export async function fetchBlocks(blockerId: string): Promise<string[]> {
  const res = await getSupabase().from('user_blocks').select('blocked_id').eq('blocker_id', blockerId)
  return (unwrap(res) ?? []).map((r: { blocked_id: string }) => r.blocked_id)
}

export type ReportReason = 'harassment' | 'abuse' | 'inappropriate_content' | 'spam' | 'other'

export async function reportUser(reporterId: string, reportedId: string, reason: ReportReason, details?: string): Promise<void> {
  const res = await getSupabase()
    .from('reports')
    .insert({ reporter_id: reporterId, reported_user_id: reportedId, reason, details: details || null })
  if (res.error) throw new Error(res.error.message)
}
