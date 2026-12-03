import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from './AuthProvider'
import { fetchCoupleContext, fetchLovePoints, fetchPartnerProfile, fetchStreak, type CoupleContext } from '@/api/couple'
import { getSupabase } from '@/lib/supabase'
import { levelFromPoints, type LevelInfo } from '@/lib/constants'
import type { CouplesRow, LovePointsRow, LoveStreaksRow, ProfilesRow } from '@/types/database'

export type CoupleStatus = 'loading' | 'none' | 'pending' | 'active'

interface CoupleState {
  status: CoupleStatus
  couple: CouplesRow | null
  coupleId: string | null
  partnerId: string | null
  partner: ProfilesRow | null
  points: LovePointsRow | null
  streak: LoveStreaksRow | null
  level: LevelInfo
  context: CoupleContext | null
  error: unknown
  refetch: () => Promise<void>
}

const CoupleContextReact = createContext<CoupleState | null>(null)

export function CoupleProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const userId = user?.id

  const ctxQuery = useQuery({
    queryKey: ['couple-context', userId],
    queryFn: () => fetchCoupleContext(userId as string),
    enabled: Boolean(userId),
    refetchInterval: (q) => (q.state.data?.couple.status === 'pending' ? 4000 : false),
  })
  const ctx = ctxQuery.data ?? null
  const coupleId = ctx?.couple.id ?? null
  const active = ctx?.couple.status === 'active'
  const partnerId = ctx?.partnerId ?? null

  const partnerQuery = useQuery({
    queryKey: ['partner', partnerId],
    queryFn: () => fetchPartnerProfile(partnerId as string),
    enabled: Boolean(partnerId) && active,
    staleTime: 30_000,
  })
  const pointsQuery = useQuery({
    queryKey: ['love-points', coupleId],
    queryFn: () => fetchLovePoints(coupleId as string),
    enabled: Boolean(coupleId) && active,
  })
  const streakQuery = useQuery({
    queryKey: ['love-streak', coupleId],
    queryFn: () => fetchStreak(coupleId as string),
    enabled: Boolean(coupleId) && active,
  })

  // Live updates: couple status changes (partner joined / disconnected) and point balance.
  useEffect(() => {
    if (!coupleId) return
    const supabase = getSupabase()
    const channel = supabase
      .channel(`couple-state:${coupleId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couples', filter: `id=eq.${coupleId}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ['couple-context'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'couple_members', filter: `couple_id=eq.${coupleId}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ['couple-context'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'love_points', filter: `couple_id=eq.${coupleId}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ['love-points', coupleId] })
        void queryClient.invalidateQueries({ queryKey: ['point-transactions'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'love_streaks', filter: `couple_id=eq.${coupleId}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ['love-streak', coupleId] })
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [coupleId, queryClient])

  const points = pointsQuery.data ?? null
  const value = useMemo<CoupleState>(() => {
    let status: CoupleStatus = 'none'
    if (!userId) status = 'none'
    else if (ctxQuery.isLoading) status = 'loading'
    else if (ctx?.couple.status === 'active') status = 'active'
    else if (ctx?.couple.status === 'pending') status = 'pending'
    return {
      status,
      couple: ctx?.couple ?? null,
      coupleId,
      partnerId,
      partner: partnerQuery.data ?? null,
      points,
      streak: streakQuery.data ?? null,
      level: levelFromPoints(points?.lifetime_earned ?? 0),
      context: ctx,
      error: ctxQuery.error,
      refetch: async () => {
        await ctxQuery.refetch()
      },
    }
  }, [userId, ctxQuery, ctx, coupleId, partnerId, partnerQuery.data, points, streakQuery.data])

  return <CoupleContextReact.Provider value={value}>{children}</CoupleContextReact.Provider>
}

export function useCouple(): CoupleState {
  const v = useContext(CoupleContextReact)
  if (!v) throw new Error('useCouple must be used within CoupleProvider')
  return v
}

/** For feature code that only renders inside the guarded app shell, where a couple always exists. */
export function useActiveCouple(): { coupleId: string; couple: CouplesRow; partnerId: string; partner: ProfilesRow | null; userId: string } {
  const { coupleId, couple, partnerId, partner } = useCouple()
  const { user } = useAuth()
  if (!coupleId || !couple || !partnerId || !user) throw new Error('useActiveCouple requires an active couple')
  return { coupleId, couple, partnerId, partner, userId: user.id }
}
