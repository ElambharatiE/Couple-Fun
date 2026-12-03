import { useQuery } from '@tanstack/react-query'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { fetchStreakSummary } from '@/api/points'
import { useCoupleTableSync } from './useCoupleTableSync'

/**
 * Effective streak (0 once more than one day was missed), plus weekly/monthly runs.
 * Falls back to the raw love_streaks row if the summary RPC is unavailable.
 */
export function useStreakSummary() {
  const { coupleId } = useActiveCouple()
  useCoupleTableSync(coupleId, 'streak-summary', ['love_streaks'], [['streak-summary', coupleId]])
  return useQuery({
    queryKey: ['streak-summary', coupleId],
    queryFn: fetchStreakSummary,
    staleTime: 30_000,
    retry: 1,
  })
}
