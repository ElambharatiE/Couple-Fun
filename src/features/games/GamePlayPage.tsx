import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, Gamepad2, Heart } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/controls'
import { EmptyState, ErrorState, ListSkeleton, LoadingScreen } from '@/components/common/common'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { celebrate } from '@/lib/celebrate'
import { completeGameSession, startGameSession, submitGameAnswer } from '@/api/games'
import { RoundView } from './RoundView'
import { ResultsView } from './ResultsView'
import { useGames, useGameSessions } from './useGames'
import { useGameSession } from './useGameSession'
import { gameErrorCode, gameErrorMessage } from './gameErrors'
import { gameIcon } from './gameIcons'
import { modeHint, parseOptions, shouldAttemptCompletion, toGameMode, type AnswerRole } from './gameLogic'

export default function GamePlayPage() {
  const { slug = '' } = useParams()
  const [params] = useSearchParams()
  const sessionId = params.get('session')
  return sessionId ? <Player sessionId={sessionId} /> : <ResolveSession slug={slug} />
}

/** No session in the URL: resume the latest active one for this game or offer to start a new one. */
function ResolveSession({ slug }: { slug: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { coupleId } = useActiveCouple()
  const games = useGames()
  const { sessions } = useGameSessions()
  const start = useMutation({
    mutationFn: () => startGameSession(slug),
    onSuccess: (s) => {
      void queryClient.invalidateQueries({ queryKey: ['game-sessions', coupleId] })
      navigate(`/app/games/${s.game_slug}?session=${s.id}`, { replace: true })
    },
    onError: (e) => toast.error(gameErrorMessage(e)),
  })

  if (games.isLoading || sessions.isLoading) return <LoadingScreen label="Finding your game…" />
  if (games.error) return <ErrorState error={games.error} onRetry={() => void games.refetch()} />
  const game = (games.data ?? []).find((g) => g.slug === slug)
  if (!game) {
    return (
      <EmptyState
        icon={Gamepad2}
        title="We couldn't find that game"
        action={
          <Button asChild variant="gradient">
            <Link to="/app/games">Browse games</Link>
          </Button>
        }
      />
    )
  }
  const resume = (sessions.data ?? []).find((s) => s.game_slug === slug && s.status === 'active')
  if (resume) return <Navigate to={`/app/games/${slug}?session=${resume.id}`} replace />

  const Icon = gameIcon(game.icon)
  const mode = toGameMode(game.mode)
  return (
    <div className="mx-auto max-w-xl animate-fade-in space-y-4">
      <BackLink />
      <Card>
        <CardContent className="space-y-4 p-6 text-center">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-gradient-to-br from-brand-blush to-brand-lavender text-brand-burgundy">
            <Icon className="h-8 w-8" aria-hidden />
          </span>
          <h1 className="text-2xl font-semibold">{game.title}</h1>
          <p className="text-muted-foreground">{game.description}</p>
          {mode && <p className="rounded-2xl bg-accent/60 px-4 py-3 text-sm">{modeHint(mode)}</p>}
          <Button variant="gradient" size="lg" className="w-full" loading={start.isPending} onClick={() => start.mutate()}>
            Start {game.rounds} rounds
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

function BackLink() {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2">
      <Link to="/app/games">
        <ArrowLeft aria-hidden /> All games
      </Link>
    </Button>
  )
}

function Player({ sessionId }: { sessionId: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { coupleId, partner } = useActiveCouple()
  const view = useGameSession(sessionId)
  const { session, game, context, progress, questions } = view
  const partnerName = partner?.display_name ?? 'Your partner'

  const [viewRound, setViewRound] = useState<number | null>(null)
  const [notReady, setNotReady] = useState<ReadonlySet<number>>(() => new Set())
  const [retryTick, setRetryTick] = useState(0)
  const completionAttempted = useRef(false)

  const submit = useMutation({
    mutationFn: (v: { round: number; role: AnswerRole; value: string }) => submitGameAnswer(sessionId, v.round, v.role, v.value),
    onSuccess: (_r, v) => {
      setNotReady((prev) => {
        const next = new Set(prev)
        next.delete(v.round)
        return next
      })
      if (v.role === 'answer' && context?.mode === 'predict') view.signalAnswered(v.round)
      void queryClient.invalidateQueries({ queryKey: ['game-answers', coupleId, sessionId] })
    },
    onError: (e, v) => {
      const code = gameErrorCode(e)
      if (code === 'answer_not_ready') setNotReady((prev) => new Set(prev).add(v.round))
      if (code === 'already_submitted' || code === 'guess_not_ready') void queryClient.invalidateQueries({ queryKey: ['game-answers', coupleId, sessionId] })
      toast.error(gameErrorMessage(e))
    },
  })

  const again = useMutation({
    mutationFn: () => startGameSession(session?.game_slug ?? ''),
    onSuccess: (s) => {
      void queryClient.invalidateQueries({ queryKey: ['game-sessions', coupleId] })
      setViewRound(null)
      completionAttempted.current = false
      navigate(`/app/games/${s.game_slug}?session=${s.id}`)
    },
    onError: (e) => toast.error(gameErrorMessage(e)),
  })

  // Idempotent completion: once nothing is left for me, ask the server to wrap up. Prompt games may need a retry
  // because my partner's responses are invisible to me, so I cannot tell when they are done.
  const status = session?.status
  const readyKey = progress?.readyToComplete ?? false
  useEffect(() => {
    if (!session || !progress) return
    if (!shouldAttemptCompletion(session.status, progress, completionAttempted.current)) return
    completionAttempted.current = true
    let timer: number | undefined
    completeGameSession(session.id)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ['game-session', coupleId, session.id] })
        void queryClient.invalidateQueries({ queryKey: ['game-sessions', coupleId] })
        void queryClient.invalidateQueries({ queryKey: ['love-points', coupleId] })
        void queryClient.invalidateQueries({ queryKey: ['point-transactions'] })
        void queryClient.invalidateQueries({ queryKey: ['game-rewarded', coupleId] })
      })
      .catch((e: unknown) => {
        if (gameErrorCode(e) === 'game_not_finished') {
          timer = window.setTimeout(() => {
            completionAttempted.current = false
            setRetryTick((n) => n + 1)
          }, 6000)
        } else {
          completionAttempted.current = false
          toast.error(gameErrorMessage(e))
        }
      })
    return () => window.clearTimeout(timer)
    // `progress` identity changes on every refetch; the flags below capture everything that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, readyKey, retryTick, session?.id])

  const completedCelebrated = useRef(false)
  useEffect(() => {
    // Small burst the moment this screen sees the game finish (the results view adds the big one).
    if (status === 'completed' && !completedCelebrated.current && viewRound !== null) {
      completedCelebrated.current = true
      celebrate('small')
    }
  }, [status, viewRound])

  if (view.isLoading) return <LoadingScreen label="Loading your game…" />
  if (view.error) return <ErrorState error={view.error} onRetry={view.refetch} />
  if (!session || !game || !context) {
    return (
      <EmptyState
        icon={Gamepad2}
        title="Game not found"
        description="This game session doesn't exist or isn't yours to see."
        action={
          <Button asChild variant="gradient">
            <Link to="/app/games">Back to games</Link>
          </Button>
        }
      />
    )
  }
  if (!progress) return <ListSkeleton rows={3} />

  if (session.status === 'completed') {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <BackLink />
        <ResultsView
          session={session}
          mode={context.mode}
          title={game.title}
          rounds={progress.rounds}
          questions={questions}
          partnerName={partnerName}
          playingAgain={again.isPending}
          onPlayAgain={() => again.mutate()}
        />
      </div>
    )
  }
  if (session.status === 'cancelled') {
    return <EmptyState icon={Gamepad2} title="This game was cancelled" action={<Button asChild variant="gradient"><Link to="/app/games">Back to games</Link></Button>} />
  }

  const shownRound = viewRound ?? progress.currentRound
  const state = shownRound !== null ? progress.rounds[shownRound] : undefined
  const question = shownRound !== null ? questions[shownRound] : undefined
  const Icon = gameIcon(game.icon)
  const percent = progress.total === 0 ? 0 : Math.round((progress.completed / progress.total) * 100)

  return (
    <div className="mx-auto max-w-2xl animate-fade-in space-y-4">
      <BackLink />
      <header className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold">{game.title}</h1>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {state && context.mode !== 'prompt'
              ? `Round ${state.round + 1} of ${progress.total}`
              : `${progress.completed} of ${progress.total} turns done`}
          </p>
        </div>
      </header>
      <Progress value={percent} aria-label="Game progress" />

      {state && question ? (
        <RoundView
          key={`${state.round}`}
          state={state}
          question={question}
          options={parseOptions(question.options)}
          mode={context.mode}
          partnerName={partnerName}
          answerSignalled={view.answerSignalled.has(state.round)}
          notReady={notReady.has(state.round)}
          busy={submit.isPending}
          hasNext={progress.currentRound !== null}
          onSubmit={(role, value) => submit.mutate({ round: state.round, role, value })}
          onNext={() => setViewRound(progress.currentRound ?? -1)}
        />
      ) : (
        <FinishingCard mode={context.mode} partnerName={partnerName} />
      )}
    </div>
  )
}

function FinishingCard({ mode, partnerName }: { mode: string; partnerName: string }) {
  return (
    <Card className="animate-pop-in">
      <CardContent className="space-y-3 p-8 text-center" role="status" aria-live="polite">
        <Heart className="mx-auto h-10 w-10 animate-heartbeat text-primary" fill="currentColor" aria-hidden />
        <h2 className="text-xl font-semibold">All rounds done!</h2>
        <p className="text-muted-foreground">
          {mode === 'prompt'
            ? `You finished your turns. We'll wrap up as soon as ${partnerName} finishes theirs.`
            : 'Tallying your score and Love Points…'}
        </p>
      </CardContent>
    </Card>
  )
}
