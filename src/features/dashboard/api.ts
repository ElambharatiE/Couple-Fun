import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from '@/api/client'
import type { CalendarEventsRow, ChallengeCompletionsRow, ChallengesRow, CoupleDailyChallengesRow, MemoriesRow, MessagesRow } from '@/types/database'
import { isOnThisDay } from './dates'

export interface DailyChallengeSummary {
  daily: CoupleDailyChallengesRow
  challenge: ChallengesRow
  completions: ChallengeCompletionsRow[]
}

/** Today's shared challenge (created on first request, server-side) plus who has completed it. */
export async function fetchDailyChallengeSummary(): Promise<DailyChallengeSummary> {
  const supabase = getSupabase()
  const daily = await rpc<CoupleDailyChallengesRow>('get_or_create_daily_challenge')
  const [challenge, completions] = await Promise.all([
    supabase.from('challenges').select('*').eq('id', daily.challenge_id).single(),
    supabase.from('challenge_completions').select('*').eq('daily_challenge_id', daily.id),
  ])
  return {
    daily,
    challenge: unwrap(challenge) as ChallengesRow,
    completions: (unwrap(completions) ?? []) as ChallengeCompletionsRow[],
  }
}

export interface MessageSummary {
  unread: number
  last: MessagesRow | null
}

export async function fetchMessageSummary(coupleId: string, userId: string): Promise<MessageSummary> {
  const supabase = getSupabase()
  const [unread, last] = await Promise.all([
    supabase
      .from('messages')
      .select('id')
      .eq('couple_id', coupleId)
      .neq('sender_id', userId)
      .is('read_at', null)
      .is('deleted_at', null)
      .limit(100),
    supabase.from('messages').select('*').eq('couple_id', coupleId).is('deleted_at', null).order('created_at', { ascending: false }).limit(1),
  ])
  return {
    unread: ((unwrap(unread) ?? []) as Array<{ id: string }>).length,
    last: ((unwrap(last) ?? []) as MessagesRow[])[0] ?? null,
  }
}

export async function fetchCalendarEvents(coupleId: string): Promise<CalendarEventsRow[]> {
  const res = await getSupabase().from('calendar_events').select('*').eq('couple_id', coupleId).order('event_date', { ascending: true }).limit(500)
  return (unwrap(res) ?? []) as CalendarEventsRow[]
}

export async function fetchOnThisDay(coupleId: string, today: string): Promise<MemoriesRow[]> {
  const res = await getSupabase().from('memories').select('*').eq('couple_id', coupleId).lt('memory_date', today).order('memory_date', { ascending: false }).limit(1000)
  return ((unwrap(res) ?? []) as MemoriesRow[]).filter((m) => isOnThisDay(m.memory_date, today))
}
