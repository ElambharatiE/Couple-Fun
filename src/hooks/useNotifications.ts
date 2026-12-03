import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '@/providers/AuthProvider'
import { fetchNotifications, refreshReminders } from '@/api/notifications'
import { getSupabase } from '@/lib/supabase'
import type { NotificationsRow } from '@/types/database'

/** Notification list with realtime inserts. Mount `useNotificationRealtime` once in the app shell. */
export function useNotifications() {
  const { user } = useAuth()
  const query = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: () => fetchNotifications(user?.id as string),
    enabled: Boolean(user),
  })
  const unread = (query.data ?? []).filter((n) => !n.read_at).length
  return { ...query, notifications: query.data ?? [], unread }
}

export function useNotificationRealtime() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const userId = user?.id

  useEffect(() => {
    if (!userId) return
    void refreshReminders().then(() => queryClient.invalidateQueries({ queryKey: ['notifications', userId] })).catch(() => undefined)
    const supabase = getSupabase()
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, (payload) => {
        const n = payload.new as NotificationsRow
        toast(n.title, { id: n.id, description: n.body ?? undefined })
        void queryClient.invalidateQueries({ queryKey: ['notifications', userId] })
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ['notifications', userId] })
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [userId, queryClient])
}
