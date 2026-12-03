import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import type { Row } from '@/types/database'

export type GameRow = Row<'games'>
export type GameQuestionRow = Row<'game_questions'>
export type GameSessionRow = Row<'game_sessions'>
export type GameAnswerRow = Row<'game_answers'>

export async function fetchGames(): Promise<GameRow[]> {
  return (unwrap(await getSupabase().from('games').select('*').order('sort_order', { ascending: true })) ?? []) as GameRow[]
}

export async function fetchGameSessions(coupleId: string, limit = 20): Promise<GameSessionRow[]> {
  const res = await getSupabase().from('game_sessions').select('*').eq('couple_id', coupleId).order('created_at', { ascending: false }).limit(limit)
  return (unwrap(res) ?? []) as GameSessionRow[]
}

export async function fetchGameSession(sessionId: string): Promise<GameSessionRow | null> {
  return unwrap(await getSupabase().from('game_sessions').select('*').eq('id', sessionId).maybeSingle()) as GameSessionRow | null
}

/** Questions come back in the order the session picked them. */
export async function fetchGameQuestions(ids: string[]): Promise<GameQuestionRow[]> {
  if (ids.length === 0) return []
  const rows = (unwrap(await getSupabase().from('game_questions').select('*').in('id', ids)) ?? []) as GameQuestionRow[]
  const byId = new Map(rows.map((q) => [q.id, q]))
  return ids.flatMap((id) => {
    const q = byId.get(id)
    return q ? [q] : []
  })
}

/** RLS only returns the partner's answer rows for rounds the caller has already taken part in. */
export async function fetchGameAnswers(sessionId: string): Promise<GameAnswerRow[]> {
  const res = await getSupabase().from('game_answers').select('*').eq('session_id', sessionId).order('round_index', { ascending: true })
  return (unwrap(res) ?? []) as GameAnswerRow[]
}

export async function fetchRewardedGameTransactions(coupleId: string, sinceIso: string): Promise<{ reason: string; created_at: string }[]> {
  const res = await getSupabase()
    .from('point_transactions')
    .select('reason, created_at')
    .eq('couple_id', coupleId)
    .in('reason', ['game', 'quiz'])
    .gte('created_at', sinceIso)
  return (unwrap(res) ?? []) as { reason: string; created_at: string }[]
}

export function startGameSession(slug: string): Promise<GameSessionRow> {
  return rpc<GameSessionRow>('start_game_session', { p_slug: slug })
}

export function submitGameAnswer(sessionId: string, round: number, role: string, value: string): Promise<{ is_correct: boolean | null }> {
  return rpc<{ is_correct: boolean | null }>('submit_game_answer', { p_session: sessionId, p_round: round, p_role: role, p_value: value })
}

export function completeGameSession(sessionId: string): Promise<GameSessionRow> {
  return rpc<GameSessionRow>('complete_game_session', { p_session: sessionId })
}
