import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { fetchRedemptions, fetchRewards } from '@/api/rewards'
import { useCoupleTableSync } from '@/features/points/useCoupleTableSync'

export function useRewards() {
  const { coupleId } = useActiveCouple()
  // `rewards` is not in the realtime publication, so a partner's edits arrive through light polling + focus refetch.
  return useQuery({ queryKey: ['rewards', coupleId], queryFn: () => fetchRewards(coupleId), refetchInterval: 30_000 })
}

export function useRedemptions() {
  const { coupleId } = useActiveCouple()
  useCoupleTableSync(coupleId, 'rewards-live', ['reward_redemptions', 'love_points'], [
    ['redemptions', coupleId],
    ['rewards', coupleId],
    ['love-points', coupleId],
    ['point-transactions', coupleId],
  ])
  return useQuery({ queryKey: ['redemptions', coupleId], queryFn: () => fetchRedemptions(coupleId) })
}

export function useInvalidateRewards() {
  const { coupleId } = useActiveCouple()
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['rewards', coupleId] })
    void queryClient.invalidateQueries({ queryKey: ['redemptions', coupleId] })
    void queryClient.invalidateQueries({ queryKey: ['love-points', coupleId] })
    void queryClient.invalidateQueries({ queryKey: ['point-transactions', coupleId] })
  }
}
