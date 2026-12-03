import { getSupabase } from '@/lib/supabase'
import { rpc, unwrap } from './client'
import type { Row } from '@/types/database'

export interface CalendarEventInput {
  title: string
  event_date: string
  kind: string
  description: string | null
  location: string | null
  recurs_yearly: boolean
  remind_days_before: number
}

export async function fetchCalendarEvents(coupleId: string): Promise<Row<'calendar_events'>[]> {
  const res = await getSupabase().from('calendar_events').select('*').eq('couple_id', coupleId).order('event_date', { ascending: true }).limit(2000)
  return (unwrap(res) ?? []) as Row<'calendar_events'>[]
}

export async function createCalendarEvent(coupleId: string, userId: string, input: CalendarEventInput): Promise<Row<'calendar_events'>> {
  const res = await getSupabase()
    .from('calendar_events')
    .insert({ ...input, couple_id: coupleId, created_by: userId })
    .select('*')
    .single()
  return unwrap(res) as Row<'calendar_events'>
}

/** Only user-created events can be edited here; system events (system_key) are managed by update_couple_details. */
export async function updateCalendarEvent(id: string, input: CalendarEventInput): Promise<void> {
  unwrap(await getSupabase().from('calendar_events').update(input).eq('id', id).is('system_key', null))
}

export async function deleteCalendarEvent(id: string): Promise<void> {
  unwrap(await getSupabase().from('calendar_events').delete().eq('id', id).is('system_key', null))
}

/** Asks the server to (re)create reminder notifications for events happening soon. Returns how many were sent. */
export async function refreshReminders(): Promise<number> {
  return rpc<number>('refresh_reminders')
}
