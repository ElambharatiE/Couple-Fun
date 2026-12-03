import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useActiveCouple } from '@/providers/CoupleProvider'
import {
  completeDailyChallenge,
  fetchChallenge,
  fetchChallengeHistory,
  fetchCompletions,
  getOrCreateDailyChallenge,
  type ChallengeRow,
  type CompleteChallengeResult,
  type DailyChallengeRow,
} from '@/api/challenges'
import { errorMessage } from '@/lib/utils'
import { useCoupleTableSync } from '@/features/points/useCoupleTableSync'
import { dateInTimezone, msUntilNextDay } from '@/features/points/timezone'
import { challengePhase, completionStatus, type ChallengePhase, type CompletionStatus } from './challengeLogic'

/** Today's date in the couple's timezone; ticks over at midnight so the challenge rolls on its own. */
export function useCoupleToday(timeZone: string): string {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 20_000)
    return () => window.clearInterval(id)
  }, [])
  return dateInTimezone(now, timeZone)
}

/** Milliseconds until the next local midnight in the couple's timezone, ticking every second. */
export function useCountdown(timeZone: string): number {
  const [ms, setMs] = useState(() => msUntilNextDay(new Date(), timeZone))
  useEffect(() => {
    const tick = () => setMs(msUntilNextDay(new Date(), timeZone))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [timeZone])
  return ms
}

interface TodayChallenge {
  daily: DailyChallengeRow
  challenge: ChallengeRow | null
}

export interface DailyChallengeState {
  isLoading: boolean
  error: unknown
  refetch: () => void
  daily: DailyChallengeRow | null
  challenge: ChallengeRow | null
  status: CompletionStatus
  phase: ChallengePhase
  isSpecial: boolean
  points: number
  /** Marks my part done; resolves with the server result (points are awarded when both finish). */
  complete: (note: string | null) => Promise<CompleteChallengeResult | null>
  completing: boolean
}

/**
 * Today's Daily Love Challenge for the couple, live. Used by the Challenges page and the dashboard.
 * Must be used inside the app shell (needs an active couple).
 */
export function useDailyChallenge(): DailyChallengeState {
  const { coupleId, userId, partnerId, couple } = useActiveCouple()
  const queryClient = useQueryClient()
  const today = useCoupleToday(couple.timezone)

  const todayQuery = useQuery({
    queryKey: ['daily-challenge', coupleId, today],
    queryFn: async (): Promise<TodayChallenge> => {
      const daily = await getOrCreateDailyChallenge()
      return { daily, challenge: await fetchChallenge(daily.challenge_id) }
    },
    staleTime: 60_000,
  })
  const dailyId = todayQuery.data?.daily.id
  const completionsQuery = useQuery({
    queryKey: ['challenge-completions', coupleId, dailyId],
    queryFn: () => fetchCompletions(dailyId as string),
    enabled: Boolean(dailyId),
  })

  useCoupleTableSync(coupleId, 'daily-challenge', ['couple_daily_challenges', 'challenge_completions'], [
    ['daily-challenge', coupleId],
    ['challenge-completions', coupleId],
    ['challenge-history', coupleId],
  ])

  const mutation = useMutation({
    mutationFn: (note: string | null) => completeDailyChallenge(dailyId as string, note),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['challenge-completions', coupleId] })
      void queryClient.invalidateQueries({ queryKey: ['challenge-history', coupleId] })
      void queryClient.invalidateQueries({ queryKey: ['love-points', coupleId] })
      void queryClient.invalidateQueries({ queryKey: ['love-streak', coupleId] })
      void queryClient.invalidateQueries({ queryKey: ['streak-summary', coupleId] })
      if (!result.both_completed) toast.success('Done! We let your partner know 💌')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const status = completionStatus(completionsQuery.data ?? [], userId, partnerId)
  const challenge = todayQuery.data?.challenge ?? null
  return {
    isLoading: todayQuery.isLoading || (Boolean(dailyId) && completionsQuery.isLoading),
    error: todayQuery.error ?? completionsQuery.error,
    refetch: () => {
      void todayQuery.refetch()
      void completionsQuery.refetch()
    },
    daily: todayQuery.data?.daily ?? null,
    challenge,
    status,
    phase: challengePhase(status),
    isSpecial: challenge?.is_special ?? false,
    points: challenge?.points ?? 10,
    complete: async (note) => {
      try {
        return await mutation.mutateAsync(note)
      } catch {
        return null
      }
    },
    completing: mutation.isPending,
  }
}

export function useChallengeHistory() {
  const { coupleId } = useActiveCouple()
  return useQuery({
    queryKey: ['challenge-history', coupleId],
    queryFn: () => fetchChallengeHistory(coupleId, 30),
  })
}
