import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, Gamepad2, Heart, Minus, RotateCcw, Star, X } from 'lucide-react'
import { Badge, Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/controls'
import { celebrate } from '@/lib/celebrate'
import { cn } from '@/lib/utils'
import type { GameQuestionRow, GameSessionRow } from '@/api/games'
import { compatibilityLabel, compatibilityPercent, isHighCompatibility, type GameMode, type RoundState } from './gameLogic'

interface ResultsViewProps {
  session: GameSessionRow
  mode: GameMode
  title: string
  rounds: RoundState[]
  questions: GameQuestionRow[]
  partnerName: string
  playingAgain: boolean
  onPlayAgain: () => void
}

export function ResultsView({ session, mode, title, rounds, questions, partnerName, playingAgain, onPlayAgain }: ResultsViewProps) {
  const percent = compatibilityPercent(mode, session.total_rounds, session.correct_count, session.matched_count)
  const celebrated = useRef(false)
  useEffect(() => {
    if (celebrated.current || !isHighCompatibility(percent)) return
    celebrated.current = true
    celebrate('big')
  }, [percent])

  const stat =
    mode === 'predict'
      ? { label: 'Correct guesses', value: `${session.correct_count}/${session.total_rounds}` }
      : mode === 'both_choose'
        ? { label: 'Matching picks', value: `${session.matched_count}/${session.total_rounds}` }
        : { label: 'Prompts played', value: `${session.total_rounds}` }

  return (
    <div className="animate-fade-in space-y-6">
      <Card className="overflow-hidden text-center">
        <div className="bg-gradient-to-br from-brand-blush/80 to-brand-lavender/70 px-6 py-8 dark:from-brand-burgundy/50 dark:to-brand-lavender/20">
          <p className="text-sm font-medium uppercase tracking-wide text-foreground/70">{title} · results</p>
          {percent !== null ? (
            <>
              <p className="mt-2 font-display text-6xl font-bold text-gradient" aria-label={`${percent} percent compatibility`}>
                {percent}%
              </p>
              <Progress className="mx-auto mt-4 max-w-xs" value={percent} aria-label="Compatibility" />
            </>
          ) : (
            <Heart className="mx-auto mt-3 h-14 w-14 animate-heartbeat text-primary" fill="currentColor" aria-hidden />
          )}
          <p className="mt-3 text-lg font-semibold">{compatibilityLabel(percent)}</p>
        </div>
        <CardContent className="grid grid-cols-2 gap-3 p-5 sm:p-6">
          <Stat label={stat.label} value={stat.value} />
          <Stat
            label="Love Points"
            value={session.points_awarded > 0 ? `+${session.points_awarded}` : '0'}
            hint={session.points_awarded > 0 ? undefined : 'Daily limit of rewarded games reached'}
            icon={<Star className="h-4 w-4 text-primary" aria-hidden />}
          />
        </CardContent>
      </Card>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button variant="gradient" size="lg" className="flex-1" loading={playingAgain} onClick={onPlayAgain}>
          <RotateCcw aria-hidden /> Play again
        </Button>
        <Button asChild variant="outline" size="lg" className="flex-1">
          <Link to="/app/games">
            <Gamepad2 aria-hidden /> All games
          </Link>
        </Button>
      </div>

      <section aria-labelledby="recap-heading" className="space-y-3">
        <h2 id="recap-heading" className="text-lg font-semibold">
          Round by round
        </h2>
        <ol className="space-y-3">
          {rounds.map((r) => {
            const q = questions[r.round]
            if (!q) return null
            return (
              <li key={r.round}>
                <Card>
                  <CardContent className="flex items-start gap-3 p-4">
                    <Outcome round={r} mode={mode} />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium">{q.prompt}</p>
                      <RecapDetail round={r} mode={mode} partnerName={partnerName} />
                    </div>
                  </CardContent>
                </Card>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}

function Stat({ label, value, hint, icon }: { label: string; value: string; hint?: string; icon?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-secondary/60 p-4">
      <p className="flex items-center justify-center gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function Outcome({ round, mode }: { round: RoundState; mode: GameMode }) {
  const good = mode === 'predict' ? round.isCorrect : mode === 'both_choose' ? round.isMatch : null
  const Icon = good === null ? Minus : good ? Check : X
  return (
    <span
      className={cn(
        'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
        good === null ? 'bg-muted text-muted-foreground' : good ? 'bg-success/15 text-success' : 'bg-destructive/10 text-destructive',
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      <span className="sr-only">{good === null ? 'Played' : good ? (mode === 'predict' ? 'Correct' : 'Matched') : mode === 'predict' ? 'Incorrect' : 'Different'}</span>
    </span>
  )
}

function RecapDetail({ round, mode, partnerName }: { round: RoundState; mode: GameMode; partnerName: string }) {
  if (mode === 'both_choose') {
    return (
      <p className="text-sm text-muted-foreground">
        You: <strong className="text-foreground">{round.myChoice?.value ?? '—'}</strong> · {partnerName}:{' '}
        <strong className="text-foreground">{round.partnerChoice?.value ?? '—'}</strong>
      </p>
    )
  }
  if (mode === 'predict') {
    const answerer = round.iAmAnswerer ? 'You' : partnerName
    const guesser = round.iAmAnswerer ? partnerName : 'You'
    return (
      <p className="text-sm text-muted-foreground">
        {answerer} answered <strong className="text-foreground">{round.answer?.value ?? '—'}</strong> · {guesser} guessed{' '}
        <strong className="text-foreground">{round.guess?.value ?? '—'}</strong>
      </p>
    )
  }
  return (
    <p className="text-sm text-muted-foreground">
      {round.iAmAnswerer ? (
        <>
          You: <strong className="text-foreground">{round.answer?.value ?? '—'}</strong>
        </>
      ) : (
        <Badge variant="muted">{partnerName}&apos;s turn</Badge>
      )}
    </p>
  )
}
