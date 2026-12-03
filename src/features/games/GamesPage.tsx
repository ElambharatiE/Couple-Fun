import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { Gamepad2, History, PlayCircle, Sparkles, Star, Trophy } from 'lucide-react'
import { Badge, Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/controls'
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { startGameSession, type GameRow, type GameSessionRow } from '@/api/games'
import { useActiveCouple } from '@/providers/CoupleProvider'
import { gameIcon } from './gameIcons'
import { useGames, useGameSessions } from './useGames'
import { compatibilityPercent, MAX_REWARDED_GAMES_PER_DAY, MODE_LABELS, rewardedGamesLeft, toGameMode } from './gameLogic'
import { gameErrorMessage } from './gameErrors'

export default function GamesPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { coupleId, userId, partner } = useActiveCouple()
  const games = useGames()
  const { sessions, rewardedToday } = useGameSessions()
  const [startingSlug, setStartingSlug] = useState<string | null>(null)

  const start = useMutation({
    mutationFn: (slug: string) => startGameSession(slug),
    onMutate: (slug) => setStartingSlug(slug),
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: ['game-sessions', coupleId] })
      navigate(`/app/games/${session.game_slug}?session=${session.id}`)
    },
    onError: (e) => toast.error(gameErrorMessage(e)),
    onSettled: () => setStartingSlug(null),
  })

  const gameBySlug = new Map((games.data ?? []).map((g) => [g.slug, g]))
  const all = sessions.data ?? []
  const active = all.filter((s) => s.status === 'active').slice(0, 4)
  const results = all.filter((s) => s.status === 'completed').slice(0, 6)
  const partnerName = partner?.display_name ?? 'your partner'
  const left = rewardedGamesLeft(rewardedToday)
  const shown = Math.min(rewardedToday, MAX_REWARDED_GAMES_PER_DAY)

  return (
    <div className="animate-fade-in space-y-8">
      <PageHeader title="Couple Games" icon={Gamepad2} description="Play together, learn something new about each other and collect Love Points." />

      <Card className="overflow-hidden border-primary/20 bg-gradient-to-br from-accent/60 to-card">
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Star className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="font-medium">
                {left > 0 ? `${left} of ${MAX_REWARDED_GAMES_PER_DAY} rewarded games left today` : 'You have used all rewarded games for today'}
              </p>
              <p className="text-sm text-muted-foreground">
                Each finished game earns 10 Love Points (+2 per correct guess in answer-and-guess games). After {MAX_REWARDED_GAMES_PER_DAY} rewarded games a day,
                you can keep playing just for fun.
              </p>
            </div>
          </div>
          <div className="w-full sm:w-40">
            <Progress value={(shown / MAX_REWARDED_GAMES_PER_DAY) * 100} aria-label="Rewarded games played today" />
            <p className="mt-1 text-right text-xs text-muted-foreground">
              {shown}/{MAX_REWARDED_GAMES_PER_DAY} today
            </p>
          </div>
        </CardContent>
      </Card>

      {active.length > 0 && (
        <section aria-labelledby="resume-heading" className="space-y-3">
          <h2 id="resume-heading" className="flex items-center gap-2 text-lg font-semibold">
            <PlayCircle className="h-5 w-5 text-primary" aria-hidden /> Continue playing
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {active.map((s) => (
              <ActiveSessionCard key={s.id} session={s} game={gameBySlug.get(s.game_slug)} startedByMe={s.created_by === userId} partnerName={partnerName} />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="library-heading" className="space-y-3">
        <h2 id="library-heading" className="flex items-center gap-2 text-lg font-semibold">
          <Sparkles className="h-5 w-5 text-primary" aria-hidden /> Choose a game
        </h2>
        {games.isLoading ? (
          <ListSkeleton rows={4} />
        ) : games.error ? (
          <ErrorState error={games.error} onRetry={() => void games.refetch()} />
        ) : (games.data ?? []).length === 0 ? (
          <EmptyState icon={Gamepad2} title="No games yet" description="Games will show up here as soon as they are available." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(games.data ?? []).map((g) => (
              <GameCard key={g.slug} game={g} busy={startingSlug === g.slug} disabled={start.isPending} onStart={() => start.mutate(g.slug)} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="results-heading" className="space-y-3">
        <h2 id="results-heading" className="flex items-center gap-2 text-lg font-semibold">
          <History className="h-5 w-5 text-primary" aria-hidden /> Recent results
        </h2>
        {sessions.isLoading ? (
          <ListSkeleton rows={2} />
        ) : sessions.error ? (
          <ErrorState error={sessions.error} onRetry={() => void sessions.refetch()} />
        ) : results.length === 0 ? (
          <EmptyState icon={Trophy} title="No finished games yet" description="Finish your first game together and your results will appear here." />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {results.map((s) => (
              <ResultCard key={s.id} session={s} game={gameBySlug.get(s.game_slug)} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function GameCard({ game, busy, disabled, onStart }: { game: GameRow; busy: boolean; disabled: boolean; onStart: () => void }) {
  const Icon = gameIcon(game.icon)
  const mode = toGameMode(game.mode)
  return (
    <Card className="group flex flex-col transition-transform hover:-translate-y-0.5">
      <CardContent className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-blush to-brand-lavender text-brand-burgundy">
            <Icon className="h-6 w-6" aria-hidden />
          </span>
          <div className="flex flex-wrap justify-end gap-1.5">
            <Badge variant="secondary">{game.rounds} rounds</Badge>
            {mode && <Badge variant="muted">{MODE_LABELS[mode]}</Badge>}
          </div>
        </div>
        <div className="flex-1">
          <h3 className="font-display text-lg font-semibold">{game.title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{game.description}</p>
        </div>
        <Button variant="gradient" onClick={onStart} loading={busy} disabled={disabled} aria-label={`Start ${game.title}`}>
          Start game
        </Button>
      </CardContent>
    </Card>
  )
}

function ActiveSessionCard({ session, game, startedByMe, partnerName }: { session: GameSessionRow; game: GameRow | undefined; startedByMe: boolean; partnerName: string }) {
  const navigate = useNavigate()
  const Icon = gameIcon(game?.icon ?? 'gamepad-2')
  return (
    <Card className="border-primary/30">
      <CardContent className="flex items-center gap-3 p-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{game?.title ?? session.game_slug}</p>
          <p className="text-xs text-muted-foreground">
            Started {startedByMe ? 'by you' : `by ${partnerName}`} {formatDistanceToNow(new Date(session.created_at), { addSuffix: true })} · {session.total_rounds} rounds
          </p>
        </div>
        <Button size="sm" onClick={() => navigate(`/app/games/${session.game_slug}?session=${session.id}`)} aria-label={`Resume ${game?.title ?? 'game'}`}>
          Resume
        </Button>
      </CardContent>
    </Card>
  )
}

function ResultCard({ session, game }: { session: GameSessionRow; game: GameRow | undefined }) {
  const mode = game ? toGameMode(game.mode) : null
  const percent = mode ? compatibilityPercent(mode, session.total_rounds, session.correct_count, session.matched_count) : null
  const Icon = gameIcon(game?.icon ?? 'gamepad-2')
  return (
    <li>
      <Card>
        <CardContent className="flex items-center gap-3 p-4">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{game?.title ?? session.game_slug}</p>
            <p className="text-xs text-muted-foreground">
              {session.completed_at ? formatDistanceToNow(new Date(session.completed_at), { addSuffix: true }) : 'Completed'}
              {mode === 'predict' && ` · ${session.correct_count}/${session.total_rounds} correct`}
              {mode === 'both_choose' && ` · ${session.matched_count}/${session.total_rounds} matched`}
            </p>
          </div>
          <div className="text-right">
            {percent !== null && <p className="font-semibold text-primary">{percent}%</p>}
            <p className="text-xs text-muted-foreground">{session.points_awarded > 0 ? `+${session.points_awarded} pts` : 'No points'}</p>
          </div>
        </CardContent>
      </Card>
    </li>
  )
}
