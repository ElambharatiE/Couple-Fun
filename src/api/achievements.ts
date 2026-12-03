import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import type { Row } from '@/types/database'
import type { AchievementStats } from '@/features/achievements/achievementLogic'

export type AchievementRow = Row<'achievements'>
export type CoupleAchievementRow = Row<'couple_achievements'>

export async function fetchAchievements(): Promise<AchievementRow[]> {
  return (unwrap(await getSupabase().from('achievements').select('*').order('sort_order', { ascending: true })) ?? []) as AchievementRow[]
}

export async function fetchCoupleAchievements(coupleId: string): Promise<CoupleAchievementRow[]> {
  const res = await getSupabase().from('couple_achievements').select('*').eq('couple_id', coupleId)
  return (unwrap(res) ?? []) as CoupleAchievementRow[]
}

async function rows<T>(promise: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  try {
    const res = await promise
    return res.error ? [] : ((res.data ?? []) as T[])
  } catch {
    return []
  }
}

/** Cheap, bounded queries behind the progress hints. A failing query just shows no hint for that item. */
export async function fetchAchievementStats(coupleId: string, longestStreak: number): Promise<AchievementStats> {
  const supabase = getSupabase()
  const [memories, drawings, games, redemptions, agreements] = await Promise.all([
    rows<{ kind: string | null }>(supabase.from('memories').select('kind').eq('couple_id', coupleId).limit(200)),
    rows<{ id: string }>(supabase.from('drawings').select('id').eq('couple_id', coupleId).limit(10)),
    rows<{ id: string }>(supabase.from('game_sessions').select('id').eq('couple_id', coupleId).eq('status', 'completed').limit(10)),
    rows<{ id: string }>(supabase.from('reward_redemptions').select('id').eq('couple_id', coupleId).eq('status', 'completed').limit(1)),
    rows<{ session_id: string }>(supabase.from('ai_agreements').select('session_id').eq('couple_id', coupleId).limit(1)),
  ])
  return {
    connected: true,
    memories: memories.length,
    trips: memories.filter((m) => m.kind === 'trip').length,
    drawings: drawings.length,
    gamesCompleted: games.length,
    longestStreak,
    fulfilledRewards: redemptions.length,
    mediatorAgreements: agreements.length,
  }
}
