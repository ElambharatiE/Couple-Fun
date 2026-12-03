import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createMemory, deleteMemory, fetchMemories, updateMemory, type MemoryAttachment, type MemoryInput } from '@/api/memories'
import { useCouple } from '@/providers/CoupleProvider'
import { todayInTimezone } from '@/features/calendar/dates'
import { onThisDay, type MemoryItem, type OnThisDayItem } from './logic'
import { useTableChanges } from './useTableChanges'

export const memoriesKey = (coupleId: string | null) => ['memories', coupleId] as const

/** All memories (with media) of the couple, kept fresh through realtime (+ a slow poll as a safety net). */
export function useMemories() {
  const { coupleId } = useCouple()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: memoriesKey(coupleId),
    queryFn: () => fetchMemories(coupleId as string),
    enabled: Boolean(coupleId),
    refetchInterval: 60_000,
  })
  useTableChanges(coupleId, ['memories', 'memory_media'], () => {
    void queryClient.invalidateQueries({ queryKey: memoriesKey(coupleId) })
  })
  return query
}

/** Memories from earlier years that happened on today's month/day (couple timezone). */
export function useOnThisDay() {
  const { couple } = useCouple()
  const query = useMemories()
  const today = todayInTimezone(couple?.timezone)
  const data = useMemo<OnThisDayItem[]>(() => onThisDay(query.data ?? [], today), [query.data, today])
  return { ...query, data }
}

/** The most recently *dated* memories, newest first. */
export function useRecentMemories(limit = 3) {
  const query = useMemories()
  const data = useMemo<MemoryItem[]>(
    () =>
      [...(query.data ?? [])]
        .sort((a, b) => b.memory_date.localeCompare(a.memory_date) || b.created_at.localeCompare(a.created_at))
        .slice(0, Math.max(0, limit)),
    [query.data, limit],
  )
  return { ...query, data }
}

export function useMemoryMutations(userId: string) {
  const { coupleId } = useCouple()
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: memoriesKey(coupleId) })

  const create = useMutation({
    mutationFn: (v: { input: MemoryInput; files: File[] }) => createMemory(coupleId as string, userId, v.input, v.files),
    onSettled: refresh,
  })
  const update = useMutation({
    mutationFn: (v: { memory: MemoryItem; input: MemoryInput; attachments: MemoryAttachment[] }) =>
      updateMemory(v.memory, userId, v.input, v.attachments),
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: (memoryId: string) => deleteMemory(memoryId), onSettled: refresh })
  return { create, update, remove }
}
