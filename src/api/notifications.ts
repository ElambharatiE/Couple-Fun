import { getSupabase } from '@/lib/supabase'
import { unwrap } from './client'
import type { NotificationsRow } from '@/types/database'

export async function fetchNotifications(userId: string, limit = 100): Promise<NotificationsRow[]> {
  const res = await getSupabase()
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit)
  return unwrap(res) ?? []
}

export async function markNotificationRead(id: string): Promise<void> {
  const res = await getSupabase().from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  const res = await getSupabase()
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null)
  if (res.error) throw new Error(res.error.message)
}

export async function deleteNotification(id: string): Promise<void> {
  const res = await getSupabase().from('notifications').delete().eq('id', id)
  if (res.error) throw new Error(res.error.message)
}

export async function refreshReminders(): Promise<number> {
  const res = await getSupabase().rpc('refresh_reminders')
  return (unwrap(res as { data: number | null; error: { message: string } | null }) ?? 0) as number
}
