import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createJournalEntry,
  deleteJournalEntry,
  fetchJournal,
  updateJournalEntry,
  type JournalAttachment,
  type JournalInput,
} from '@/api/journal'
import { useCouple } from '@/providers/CoupleProvider'
import { useAuth } from '@/providers/AuthProvider'
import { useTableChanges } from '@/features/memories/useTableChanges'
import type { JournalEntry } from './logic'

export const journalKey = (coupleId: string | null) => ['journal', coupleId] as const

/**
 * Entries the user may read. Realtime covers shared entries only when the tables are published;
 * a short poll keeps the list fresh either way.
 */
export function useJournal() {
  const { coupleId } = useCouple()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const userId = user?.id ?? null
  const query = useQuery({
    queryKey: [...journalKey(coupleId), userId],
    queryFn: () => fetchJournal(coupleId as string, userId as string),
    enabled: Boolean(coupleId && userId),
    refetchInterval: 30_000,
  })
  useTableChanges(coupleId, ['journal_entries', 'journal_media'], () => {
    void queryClient.invalidateQueries({ queryKey: journalKey(coupleId) })
  })
  return query
}

export function useJournalMutations(userId: string) {
  const { coupleId } = useCouple()
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: journalKey(coupleId) })

  const create = useMutation({
    mutationFn: (v: { input: JournalInput; files: File[] }) => createJournalEntry(coupleId as string, userId, v.input, v.files),
    onSettled: refresh,
  })
  const update = useMutation({
    mutationFn: (v: { entry: JournalEntry; input: JournalInput; attachments: JournalAttachment[] }) =>
      updateJournalEntry(v.entry, userId, v.input, v.attachments),
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: (id: string) => deleteJournalEntry(id), onSettled: refresh })
  return { create, update, remove }
}
