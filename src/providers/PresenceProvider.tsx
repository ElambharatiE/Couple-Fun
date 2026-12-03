import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useAuth } from './AuthProvider'
import { useActiveCouple } from './CoupleProvider'
import { createCoupleChannel, removeChannel } from '@/lib/realtime'
import { touchPresence } from '@/api/profile'

interface PresenceState {
  partnerOnline: boolean
  partnerTyping: boolean
  /** Broadcast our typing state to the partner (debounced by caller). */
  setTyping: (typing: boolean) => void
  /** Shared private couple channel; use `createCoupleChannel` for feature-specific channels. */
  connected: boolean
}

const PresenceContext = createContext<PresenceState | null>(null)

/** Tracks online presence and typing over the private `couple:{id}` realtime channel. */
export function PresenceProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const { coupleId, partnerId, userId } = useActiveCouple()
  const [partnerOnline, setPartnerOnline] = useState(false)
  const [partnerTyping, setPartnerTyping] = useState(false)
  const [connected, setConnected] = useState(false)
  const channelRef = useRef<RealtimeChannel | null>(null)
  const typingTimer = useRef<number | null>(null)
  const share = profile?.show_online_status ?? true

  useEffect(() => {
    const channel = createCoupleChannel(coupleId, undefined, { presenceKey: userId })
    channelRef.current = channel
    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState()
        setPartnerOnline(Object.keys(state).includes(partnerId))
      })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        if ((payload as { user_id?: string })?.user_id !== partnerId) return
        const typing = Boolean((payload as { typing?: boolean }).typing)
        setPartnerTyping(typing)
        if (typingTimer.current) window.clearTimeout(typingTimer.current)
        if (typing) typingTimer.current = window.setTimeout(() => setPartnerTyping(false), 4000)
      })
      .subscribe(async (status) => {
        setConnected(status === 'SUBSCRIBED')
        if (status === 'SUBSCRIBED' && share) await channel.track({ user_id: userId, online_at: new Date().toISOString() })
      })
    return () => {
      if (typingTimer.current) window.clearTimeout(typingTimer.current)
      channelRef.current = null
      removeChannel(channel)
      setConnected(false)
      setPartnerOnline(false)
    }
  }, [coupleId, partnerId, userId, share])

  useEffect(() => {
    if (!share) return
    void touchPresence()
    const id = window.setInterval(() => void touchPresence(), 60_000)
    return () => window.clearInterval(id)
  }, [share])

  const setTyping = useCallback(
    (typing: boolean) => {
      void channelRef.current?.send({ type: 'broadcast', event: 'typing', payload: { user_id: userId, typing } })
    },
    [userId],
  )

  const value = useMemo(() => ({ partnerOnline, partnerTyping, setTyping, connected }), [partnerOnline, partnerTyping, setTyping, connected])
  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>
}

export function usePresence(): PresenceState {
  const ctx = useContext(PresenceContext)
  if (!ctx) throw new Error('usePresence must be used within PresenceProvider')
  return ctx
}
