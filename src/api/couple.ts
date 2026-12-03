import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import type { CoupleMembersRow, CouplesRow, LovePointsRow, LoveStreaksRow, ProfilesRow } from '@/types/database'

export interface CoupleContext {
  couple: CouplesRow
  members: CoupleMembersRow[]
  partnerId: string | null
}

/** Finds the signed-in user's live couple (pending or active), if any. */
export async function fetchCoupleContext(userId: string): Promise<CoupleContext | null> {
  const supabase = getSupabase()
  const mine = unwrap(
    await supabase.from('couple_members').select('*').eq('user_id', userId).is('left_at', null).maybeSingle(),
  ) as CoupleMembersRow | null
  if (!mine) return null
  const [couple, members] = await Promise.all([
    supabase.from('couples').select('*').eq('id', mine.couple_id).single(),
    supabase.from('couple_members').select('*').eq('couple_id', mine.couple_id).is('left_at', null),
  ])
  const memberRows = (unwrap(members) ?? []) as CoupleMembersRow[]
  return {
    couple: unwrap(couple) as CouplesRow,
    members: memberRows,
    partnerId: memberRows.find((m) => m.user_id !== userId)?.user_id ?? null,
  }
}

export async function createCouple(timezone: string): Promise<CouplesRow> {
  return rpc<CouplesRow>('create_couple', { p_timezone: timezone })
}

export type JoinStatus = 'connected' | 'invalid_code' | 'already_connected' | 'own_code' | 'rate_limited'
export interface JoinResult {
  status: JoinStatus
  couple_id?: string
}

export async function joinCouple(code: string): Promise<JoinResult> {
  return rpc<JoinResult>('join_couple', { p_code: code.trim().toUpperCase() })
}

export interface CoupleDetailsPatch {
  nickname?: string | null
  relationship_start_date?: string | null
  anniversary_date?: string | null
  photo_path?: string | null
  timezone?: string
  surprise_gifts?: boolean
  complete_setup?: boolean
}

export async function updateCoupleDetails(patch: CoupleDetailsPatch): Promise<CouplesRow> {
  return rpc<CouplesRow>('update_couple_details', { p_patch: patch })
}

export async function disconnectCouple(): Promise<void> {
  await rpc<void>('disconnect_couple', { p_confirm: 'DISCONNECT' })
}

export async function fetchLovePoints(coupleId: string): Promise<LovePointsRow | null> {
  return unwrap(await getSupabase().from('love_points').select('*').eq('couple_id', coupleId).maybeSingle())
}

export async function fetchStreak(coupleId: string): Promise<LoveStreaksRow | null> {
  return unwrap(await getSupabase().from('love_streaks').select('*').eq('couple_id', coupleId).maybeSingle())
}

export async function fetchPartnerProfile(partnerId: string): Promise<ProfilesRow | null> {
  return unwrap(await getSupabase().from('profiles').select('*').eq('id', partnerId).maybeSingle())
}
