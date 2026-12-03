import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createCalendarEvent,
  deleteCalendarEvent,
  fetchCalendarEvents,
  updateCalendarEvent,
  type CalendarEventInput,
} from '@/api/calendar'
import { useCouple } from '@/providers/CoupleProvider'
import { useTableChanges } from '@/features/memories/useTableChanges'
import type { Row } from '@/types/database'
import { todayInTimezone, type Ymd } from './dates'
import { upcomingOccurrences, type Occurrence } from './recurrence'

export type CalendarEvent = Row<'calendar_events'>

export const calendarKey = (coupleId: string | null) => ['calendar', coupleId] as const

/** Today's date in the couple's timezone. */
export function useCoupleToday(): Ymd {
  const { couple } = useCouple()
  return todayInTimezone(couple?.timezone)
}

export function useCalendarEvents() {
  const { coupleId } = useCouple()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: calendarKey(coupleId),
    queryFn: () => fetchCalendarEvents(coupleId as string),
    enabled: Boolean(coupleId),
    refetchInterval: 60_000,
  })
  useTableChanges(coupleId, ['calendar_events'], () => {
    void queryClient.invalidateQueries({ queryKey: calendarKey(coupleId) })
  })
  return query
}

/** Next occurrences (yearly events expanded, system events included), soonest first. */
export function useUpcomingEvents(limit = 5) {
  const query = useCalendarEvents()
  const today = useCoupleToday()
  const data = useMemo<Occurrence<CalendarEvent>[]>(() => upcomingOccurrences(query.data ?? [], today, limit), [query.data, today, limit])
  return { ...query, data }
}

export function useCalendarMutations(userId: string) {
  const { coupleId } = useCouple()
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: calendarKey(coupleId) })
  const create = useMutation({
    mutationFn: (input: CalendarEventInput) => createCalendarEvent(coupleId as string, userId, input),
    onSettled: refresh,
  })
  const update = useMutation({
    mutationFn: (v: { id: string; input: CalendarEventInput }) => updateCalendarEvent(v.id, v.input),
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: (id: string) => deleteCalendarEvent(id), onSettled: refresh })
  return { create, update, remove }
}
