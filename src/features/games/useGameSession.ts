import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { fetchGameAnswers, fetchGameQuestions, fetchGameSession, type GameQuestionRow, type GameRow, type GameSessionRow } from '@/api/games'
import { createCoupleChannel, removeChannel } from '@/lib/realtime'
import { useCoupleTableSync } from '@/features/points/useCoupleTableSync'
import { useGames } from './useGames'
import { computeProgress, parseOptions, toGameMode, type GameContext, type SessionProgress } from './gameLogic'

export interface GameSessionView {
  isLoading: boolean
  error: unknown
  refetch: () => void
  session: GameSessionRow | null
  game: GameRow | null
  questions: GameQuestionRow[]
  context: GameContext | null
  progress: SessionProgress | null
  /** Rounds for which my partner told us (via broadcast) that their answer is in, so my guess can go through. */
  answerSignalled: ReadonlySet<number>
  /** Tell my partner my answer for `round` is in. Best effort. */
  signalAnswered: (round: number) => void
}

const BROADCAST_EVENT = 'answered'

/**
 * Live state of one game session.
 * - game_sessions/game_answers changes (RLS-filtered) invalidate the queries.
 * - The partner's answer row is hidden by RLS until I have answered the round, so a tiny broadcast tells the
 *   guesser when the answer is in. Slow polling is a safety net (e.g. missed events while offline).
 */
export function useGameSession(sessionId: string | null): GameSessionView {
  const { coupleId, userId, partnerId } = useActiveCouple()
  const games = useGames()

  const sessionQuery = useQuery({
    queryKey: ['game-session', coupleId, sessionId],
    queryFn: () => fetchGameSession(sessionId as string),
    enabled: Boolean(sessionId),
    refetchInterval: (q) => (q.state.data?.status === 'active' ? 10_000 : false),
  })
  const session = sessionQuery.data ?? null
  const active = session?.status === 'active'

  const questionsQuery = useQuery({
    queryKey: ['game-questions', session?.question_ids.join(',')],
    queryFn: () => fetchGameQuestions(session?.question_ids ?? []),
    enabled: Boolean(session),
    staleTime: Infinity,
  })
  const answersQuery = useQuery({
    queryKey: ['game-answers', coupleId, sessionId],
    queryFn: () => fetchGameAnswers(sessionId as string),
    enabled: Boolean(sessionId),
    refetchInterval: active ? 8_000 : false,
  })

  useCoupleTableSync(coupleId, 'game-play', ['game_sessions', 'game_answers'], [
    ['game-session', coupleId, sessionId],
    ['game-answers', coupleId, sessionId],
    ['game-sessions', coupleId],
  ])

  const [signalled, setSignalled] = useState<ReadonlySet<number>>(() => new Set())
  const channelRef = useRef<RealtimeChannel | null>(null)
  useEffect(() => {
    if (!sessionId) return
    const channel = createCoupleChannel(coupleId, `game:${sessionId}`)
    channel
      .on('broadcast', { event: BROADCAST_EVENT }, (message: { payload?: { round?: unknown } }) => {
        const round = message.payload?.round
        if (typeof round === 'number') setSignalled((prev) => new Set(prev).add(round))
      })
      .subscribe()
    channelRef.current = channel
    return () => {
      channelRef.current = null
      removeChannel(channel)
    }
  }, [coupleId, sessionId])

  const signalAnswered = useCallback((round: number) => {
    void channelRef.current?.send({ type: 'broadcast', event: BROADCAST_EVENT, payload: { round } })
  }, [])

  const game = useMemo(() => (session ? ((games.data ?? []).find((g) => g.slug === session.game_slug) ?? null) : null), [games.data, session])
  const questions = useMemo(() => questionsQuery.data ?? [], [questionsQuery.data])
  const answers = answersQuery.data

  const context = useMemo<GameContext | null>(() => {
    const mode = game ? toGameMode(game.mode) : null
    if (!session || !mode) return null
    return { mode, createdBy: session.created_by, me: userId, partner: partnerId, totalRounds: session.total_rounds }
  }, [game, session, userId, partnerId])

  const progress = useMemo(() => {
    if (!context || !answers || questions.length < context.totalRounds) return null
    return computeProgress(context, answers, questions.map((q) => parseOptions(q.options)))
  }, [context, answers, questions])

  return {
    isLoading: sessionQuery.isLoading || games.isLoading || (Boolean(session) && (questionsQuery.isLoading || answersQuery.isLoading)),
    error: sessionQuery.error ?? questionsQuery.error ?? answersQuery.error ?? games.error,
    refetch: () => {
      void sessionQuery.refetch()
      void answersQuery.refetch()
    },
    session,
    game,
    questions,
    context,
    progress,
    answerSignalled: signalled,
    signalAnswered,
  }
}
