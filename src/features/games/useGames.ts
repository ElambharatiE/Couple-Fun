import { useQuery } from '@tanstack/react-query'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { fetchGames, fetchGameSessions, fetchRewardedGameTransactions } from '@/api/games'
import { useCoupleTableSync } from '@/features/points/useCoupleTableSync'
import { sinceForToday } from '@/features/points/timezone'
import { rewardedGamesToday } from './gameLogic'

export function useGames() {
  return useQuery({ queryKey: ['games'], queryFn: fetchGames, staleTime: 5 * 60_000 })
}

/** Couple's game sessions (newest first) and today's rewarded-game count, live. */
export function useGameSessions() {
  const { coupleId, couple } = useActiveCouple()
  useCoupleTableSync(coupleId, 'game-sessions', ['game_sessions', 'point_transactions'], [
    ['game-sessions', coupleId],
    ['game-rewarded', coupleId],
  ])
  const sessions = useQuery({
    queryKey: ['game-sessions', coupleId],
    queryFn: () => fetchGameSessions(coupleId, 30),
  })
  const txns = useQuery({
    queryKey: ['game-rewarded', coupleId],
    queryFn: () => fetchRewardedGameTransactions(coupleId, sinceForToday(new Date())),
  })
  return {
    sessions,
    rewardedToday: rewardedGamesToday(txns.data ?? [], couple.timezone),
  }
}
