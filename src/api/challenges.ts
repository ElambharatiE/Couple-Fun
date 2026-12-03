import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import type { Row } from '@/types/database'

export type ChallengeRow = Row<'challenges'>
export type DailyChallengeRow = Row<'couple_daily_challenges'>
export type ChallengeCompletionRow = Row<'challenge_completions'>

export interface CompleteChallengeResult {
  completions: number
  both_completed: boolean
  points_awarded: number
}

export function getOrCreateDailyChallenge(): Promise<DailyChallengeRow> {
  return rpc<DailyChallengeRow>('get_or_create_daily_challenge')
}

export async function fetchChallenge(id: string): Promise<ChallengeRow | null> {
  return unwrap(await getSupabase().from('challenges').select('*').eq('id', id).maybeSingle()) as ChallengeRow | null
}

export async function fetchCompletions(dailyId: string): Promise<ChallengeCompletionRow[]> {
  const res = await getSupabase().from('challenge_completions').select('*').eq('daily_challenge_id', dailyId)
  return (unwrap(res) ?? []) as ChallengeCompletionRow[]
}

export function completeDailyChallenge(dailyId: string, note: string | null): Promise<CompleteChallengeResult> {
  return rpc<CompleteChallengeResult>('complete_daily_challenge', { p_daily: dailyId, p_note: note })
}

export interface ChallengeHistoryItem {
  daily: DailyChallengeRow
  challenge: ChallengeRow | undefined
  completions: ChallengeCompletionRow[]
}

/** Past daily challenges (newest first) with their challenge and both partners' completions. */
export async function fetchChallengeHistory(coupleId: string, limit = 30): Promise<ChallengeHistoryItem[]> {
  const supabase = getSupabase()
  const dailies = (unwrap(
    await supabase.from('couple_daily_challenges').select('*').eq('couple_id', coupleId).order('challenge_date', { ascending: false }).limit(limit),
  ) ?? []) as DailyChallengeRow[]
  if (dailies.length === 0) return []
  const [challenges, completions] = await Promise.all([
    supabase.from('challenges').select('*').in('id', [...new Set(dailies.map((d) => d.challenge_id))]),
    supabase.from('challenge_completions').select('*').in('daily_challenge_id', dailies.map((d) => d.id)),
  ])
  const challengeById = new Map(((unwrap(challenges) ?? []) as ChallengeRow[]).map((c) => [c.id, c]))
  const completionRows = (unwrap(completions) ?? []) as ChallengeCompletionRow[]
  return dailies.map((daily) => ({
    daily,
    challenge: challengeById.get(daily.challenge_id),
    completions: completionRows.filter((c) => c.daily_challenge_id === daily.id),
  }))
}
