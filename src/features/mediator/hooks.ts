import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { getSupabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/utils'
import {
  closeMediatorSession,
  createMediatorSession,
  fetchAgreement,
  fetchMediatorSessions,
  fetchStatements,
  fetchVotes,
  generateMediatorSummary,
  submitMediatorStatement,
  voteAiSolution,
  type AiError,
} from '@/api/ai'

/** Fallback when realtime is unavailable; RLS keeps partner text hidden either way. */
const POLL_MS = 6000

const keys = {
  sessions: (coupleId: string) => ['ai_sessions', coupleId] as const,
  statements: (sessionId: string) => ['ai_session_statements', sessionId] as const,
  votes: (sessionId: string) => ['ai_solution_votes', sessionId] as const,
  agreement: (sessionId: string) => ['ai_agreements', sessionId] as const,
}

const TABLES = ['ai_sessions', 'ai_session_statements', 'ai_solution_votes', 'ai_agreements'] as const

/** Invalidates mediator queries whenever any mediator table changes for this couple. */
export function useMediatorRealtime(coupleId: string): void {
  const qc = useQueryClient()
  useEffect(() => {
    const supabase = getSupabase()
    const filter = `couple_id=eq.${coupleId}`
    let channel = supabase.channel(`mediator:${coupleId}:${Math.random().toString(36).slice(2, 8)}`)
    for (const table of TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, () => {
        void qc.invalidateQueries({ queryKey: ['ai_sessions'] })
        void qc.invalidateQueries({ queryKey: ['ai_session_statements'] })
        void qc.invalidateQueries({ queryKey: ['ai_solution_votes'] })
        void qc.invalidateQueries({ queryKey: ['ai_agreements'] })
      })
    }
    channel.subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [coupleId, qc])
}

export function useMediatorSessions(coupleId: string) {
  return useQuery({ queryKey: keys.sessions(coupleId), queryFn: () => fetchMediatorSessions(coupleId), refetchInterval: POLL_MS })
}

export function useStatements(sessionId: string | null, enabled = true) {
  return useQuery({
    queryKey: keys.statements(sessionId ?? 'none'),
    queryFn: () => fetchStatements(sessionId as string),
    enabled: Boolean(sessionId) && enabled,
    refetchInterval: POLL_MS,
  })
}

export function useVotes(sessionId: string | null, enabled = true) {
  return useQuery({
    queryKey: keys.votes(sessionId ?? 'none'),
    queryFn: () => fetchVotes(sessionId as string),
    enabled: Boolean(sessionId) && enabled,
    refetchInterval: POLL_MS,
  })
}

export function useAgreement(sessionId: string | null, enabled = true) {
  return useQuery({
    queryKey: keys.agreement(sessionId ?? 'none'),
    queryFn: () => fetchAgreement(sessionId as string),
    enabled: Boolean(sessionId) && enabled,
  })
}

function useRefreshAll() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['ai_sessions'] }),
      qc.invalidateQueries({ queryKey: ['ai_session_statements'] }),
      qc.invalidateQueries({ queryKey: ['ai_solution_votes'] }),
      qc.invalidateQueries({ queryKey: ['ai_agreements'] }),
    ])
}

export function useCreateSession(onCreated: (id: string) => void) {
  const refresh = useRefreshAll()
  return useMutation({
    mutationFn: (topic: string) => createMediatorSession(topic),
    onSuccess: async (row) => {
      await refresh()
      onCreated(row.id)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
}

export function useSubmitStatement(sessionId: string) {
  const refresh = useRefreshAll()
  return useMutation({
    mutationFn: (v: { what: string; felt: string; needed: string }) => submitMediatorStatement(sessionId, v.what, v.felt, v.needed),
    onSuccess: async (res) => {
      await refresh()
      toast.success(res.both_submitted ? 'Both sides are in.' : 'Saved privately. Waiting for your partner.')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
}

/** Errors are surfaced via the mutation state so the page can show AI-specific states. */
export function useGenerateSummary(sessionId: string) {
  const refresh = useRefreshAll()
  return useMutation<unknown, AiError, void>({
    mutationFn: () => generateMediatorSummary(sessionId),
    onSuccess: () => refresh(),
  })
}

export function useVote(sessionId: string, onAgreed: () => void) {
  const refresh = useRefreshAll()
  return useMutation({
    mutationFn: (solutionId: string) => voteAiSolution(sessionId, solutionId),
    onSuccess: async (res) => {
      await refresh()
      if (res.agreed) onAgreed()
      else if (res.mismatch) toast('You chose different options. You can change your vote and try again.')
      else toast.success('Vote saved.')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
}

export function useCloseSession(sessionId: string) {
  const refresh = useRefreshAll()
  return useMutation({
    mutationFn: () => closeMediatorSession(sessionId),
    onSuccess: async () => {
      await refresh()
      toast.success('Session closed.')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
}
