import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import type { Row } from '@/types/database'

export type RewardRow = Row<'rewards'>
export type RedemptionRow = Row<'reward_redemptions'>

export interface RewardInput {
  name: string
  description: string | null
  points_required: number
  image_url: string | null
}

export async function fetchRewards(coupleId: string): Promise<RewardRow[]> {
  const res = await getSupabase().from('rewards').select('*').eq('couple_id', coupleId).order('points_required', { ascending: true })
  return (unwrap(res) ?? []) as RewardRow[]
}

export async function createReward(coupleId: string, userId: string, input: RewardInput): Promise<RewardRow> {
  const res = await getSupabase()
    .from('rewards')
    .insert({ couple_id: coupleId, created_by: userId, is_default: false, ...input })
    .select('*')
    .single()
  return unwrap(res) as RewardRow
}

export async function updateReward(id: string, patch: Partial<RewardInput> & { is_active?: boolean }): Promise<RewardRow> {
  const res = await getSupabase().from('rewards').update(patch).eq('id', id).select('*').single()
  return unwrap(res) as RewardRow
}

/** Default rewards cannot be deleted (RLS); archive them instead. */
export async function deleteReward(id: string): Promise<void> {
  unwrap(await getSupabase().from('rewards').delete().eq('id', id))
}

export async function fetchRedemptions(coupleId: string, limit = 100): Promise<RedemptionRow[]> {
  const res = await getSupabase().from('reward_redemptions').select('*').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(limit)
  return (unwrap(res) ?? []) as RedemptionRow[]
}

export const requestReward = (rewardId: string) => rpc<RedemptionRow>('request_reward', { p_reward: rewardId })
export const respondRedemption = (id: string, action: 'accept' | 'decline') => rpc<RedemptionRow>('respond_redemption', { p_id: id, p_action: action })
export const completeRedemption = (id: string) => rpc<RedemptionRow>('complete_redemption', { p_id: id })
export const cancelRedemption = (id: string) => rpc<RedemptionRow>('cancel_redemption', { p_id: id })
