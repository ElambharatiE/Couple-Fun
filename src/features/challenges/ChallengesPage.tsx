import { useEffect, useRef, useState } from 'react'
import { CalendarClock, Check, Clock, Flame, Gift, Heart, Sparkles, Trophy } from 'lucide-react'
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/controls'
import { PageHeader, EmptyState, ErrorState } from '@/components/common/common'
import { useActiveCouple, useCouple } from '@/providers/CoupleProvider'
import { celebrate } from '@/lib/celebrate'
import { cn } from '@/lib/utils'
import { formatCountdown } from '@/features/points/timezone'
import { useStreakSummary } from '@/features/points/hooks'
import { useChallengeHistory, useCountdown, useDailyChallenge, type DailyChallengeState } from './hooks'
import { buildHistoryEntry, nextStreakMilestone, NOTE_MAX_LENGTH, STREAK_MILESTONES } from './challengeLogic'

export default function ChallengesPage() {
  const daily = useDailyChallenge()
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Daily Love Challenge" description="One small thing a day to keep the spark alive. Points arrive when you both finish." />
      <TodayCard daily={daily} />
      <StreakCard />
      <HistorySection todayId={daily.daily?.id} />
    </div>
  )
}

function TodayCard({ daily }: { daily: DailyChallengeState }) {
  const { partner, couple } = useActiveCouple()
  const countdown = useCountdown(couple.timezone)
  const [note, setNote] = useState('')
  const [earned, setEarned] = useState<number | null>(null)
  const partnerName = partner?.display_name ?? 'Your partner'

  // Celebrate once when the challenge flips to "both done" while this page is open (or when I'm the one finishing it).
  const wasBothDone = useRef<boolean | null>(null)
  const bothDone = daily.status.bothDone
  useEffect(() => {
    if (daily.isLoading) return
    if (wasBothDone.current === false && bothDone) {
      celebrate('big')
      setEarned(daily.points)
    }
    wasBothDone.current = bothDone
  }, [bothDone, daily.isLoading, daily.points])

  if (daily.isLoading) return <Skeleton className="h-64 w-full rounded-3xl" />
  if (daily.error || !daily.daily || !daily.challenge) {
    return <ErrorState error={daily.error ?? new Error('No challenge available right now')} onRetry={daily.refetch} />
  }
  const { challenge, phase, status } = daily

  const submit = async () => {
    await daily.complete(note.trim() === '' ? null : note.trim())
    setNote('')
  }

  return (
    <Card className="overflow-hidden animate-fade-in">
      <div
        className={cn(
          'px-5 py-6 sm:px-8',
          daily.isSpecial
            ? 'bg-gradient-to-br from-amber-100 via-brand-blush to-brand-lavender dark:from-amber-900/30 dark:via-brand-burgundy/40 dark:to-brand-lavender/20'
            : 'bg-gradient-to-br from-brand-blush/80 to-brand-lavender/60 dark:from-brand-burgundy/40 dark:to-brand-lavender/20',
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          {daily.isSpecial ? (
            <Badge className="gap-1">
              <Sparkles className="h-3 w-3" aria-hidden /> Special Sunday challenge
            </Badge>
          ) : (
            <Badge variant="muted" className="capitalize">
              {challenge.category}
            </Badge>
          )}
          <Badge variant="outline" className="gap-1">
            <Gift className="h-3 w-3" aria-hidden /> +{daily.points} Love Points
          </Badge>
        </div>
        <h2 className="mt-3 font-display text-2xl font-bold sm:text-3xl">{challenge.title}</h2>
        <p className="mt-2 text-base leading-relaxed text-foreground/85">{challenge.prompt}</p>
      </div>

      <CardContent className="space-y-5 p-5 sm:p-8">
        <ul className="grid grid-cols-2 gap-3" aria-label="Completion status">
          <PersonStatus name="You" done={status.meDone} note={status.mine?.note ?? null} />
          <PersonStatus name={partnerName} done={status.partnerDone} note={status.partner?.note ?? null} />
        </ul>

        {phase === 'both_done' ? (
          <div className="animate-pop-in rounded-2xl bg-success/10 p-5 text-center" role="status">
            <Trophy className="mx-auto h-9 w-9 text-success" aria-hidden />
            <p className="mt-2 text-lg font-semibold">You both did it! 🎉</p>
            <p className="text-sm text-muted-foreground">
              {earned ?? daily.points} Love Points were added to your balance. See you tomorrow!
            </p>
          </div>
        ) : phase === 'waiting_partner' ? (
          <div className="rounded-2xl bg-accent/50 p-5 text-center" role="status">
            <Clock className="mx-auto h-7 w-7 text-primary" aria-hidden />
            <p className="mt-2 font-semibold">Nice — you&apos;re done!</p>
            <p className="text-sm text-muted-foreground">
              Waiting for {partnerName}. You&apos;ll earn {daily.points} points as soon as they finish too.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {phase === 'partner_waiting_you' && (
              <p className="rounded-2xl bg-accent/50 px-4 py-3 text-sm" role="status">
                💌 {partnerName} already did today&apos;s challenge — your turn!
              </p>
            )}
            <div className="space-y-1.5">
              <label htmlFor="challenge-note" className="text-sm font-medium">
                Add a note <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <textarea
                id="challenge-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={NOTE_MAX_LENGTH}
                rows={3}
                placeholder="How did it go? Something sweet to remember…"
                className="w-full resize-none rounded-2xl border border-input bg-background px-4 py-3 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <p className="text-right text-xs text-muted-foreground">
                {note.length}/{NOTE_MAX_LENGTH}
              </p>
            </div>
            <Button variant="gradient" size="lg" className="w-full" loading={daily.completing} onClick={() => void submit()}>
              <Check aria-hidden /> Mark as done
            </Button>
          </div>
        )}

        <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
          <CalendarClock className="h-4 w-4" aria-hidden />
          Next challenge in <span className="font-mono font-semibold text-foreground tabular-nums">{formatCountdown(countdown)}</span>
        </p>
      </CardContent>
    </Card>
  )
}

function PersonStatus({ name, done, note }: { name: string; done: boolean; note: string | null }) {
  return (
    <li className={cn('rounded-2xl border p-3 transition-colors', done ? 'border-success/40 bg-success/10' : 'border-dashed bg-muted/40')}>
      <div className="flex items-center gap-2">
        <span
          className={cn('flex h-7 w-7 items-center justify-center rounded-full', done ? 'bg-success text-white' : 'bg-muted text-muted-foreground')}
          aria-hidden
        >
          {done ? <Check className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{name}</p>
          <p className="text-xs text-muted-foreground">{done ? 'Done ✓' : 'Not yet'}</p>
        </div>
      </div>
      {done && note && <p className="mt-2 line-clamp-3 text-xs italic text-muted-foreground">“{note}”</p>}
    </li>
  )
}

function StreakCard() {
  const { streak } = useCouple()
  const summary = useStreakSummary()
  const current = summary.data?.current ?? streak?.current_streak ?? 0
  const longest = summary.data?.longest ?? streak?.longest_streak ?? 0
  const next = nextStreakMilestone(current)
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Flame className="h-5 w-5 text-orange-500" aria-hidden /> Love streak
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-end gap-6">
          <div>
            <p className="text-4xl font-bold tabular-nums">{current}</p>
            <p className="text-xs text-muted-foreground">{current === 1 ? 'day' : 'days'} in a row</p>
          </div>
          <div>
            <p className="text-xl font-semibold tabular-nums">{longest}</p>
            <p className="text-xs text-muted-foreground">longest</p>
          </div>
          {summary.data && (
            <div>
              <p className="text-xl font-semibold tabular-nums">{summary.data.completed_challenges}</p>
              <p className="text-xs text-muted-foreground">challenges done</p>
            </div>
          )}
        </div>
        {next ? (
          <div className="space-y-1.5">
            <Progress value={next.progress} aria-label={`Progress to a ${next.days} day streak`} />
            <p className="text-sm text-muted-foreground">
              {next.remaining} more {next.remaining === 1 ? 'day' : 'days'} to a <strong className="text-foreground">{next.days}-day streak</strong> · +{next.bonus} bonus points
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">You&apos;ve unlocked every streak bonus. Legends! 👑</p>
        )}
        <ul className="flex flex-wrap gap-2" aria-label="Streak milestones">
          {STREAK_MILESTONES.map((m) => (
            <li key={m.days}>
              <Badge variant={longest >= m.days ? 'default' : 'muted'}>
                {longest >= m.days ? '✓' : '🔒'} {m.days} days · +{m.bonus}
              </Badge>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">A single missed day won&apos;t break your streak.</p>
      </CardContent>
    </Card>
  )
}

function HistorySection({ todayId }: { todayId: string | undefined }) {
  const { userId, partnerId, partner } = useActiveCouple()
  const history = useChallengeHistory()
  const partnerName = partner?.display_name ?? 'Partner'

  return (
    <section aria-labelledby="history-heading" className="space-y-3">
      <h2 id="history-heading" className="text-lg font-semibold">
        Past challenges
      </h2>
      {history.isLoading ? (
        <Skeleton className="h-40 w-full rounded-3xl" />
      ) : history.error ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} />
      ) : (
        (() => {
          const items = (history.data ?? []).filter((h) => h.daily.id !== todayId)
          if (items.length === 0) {
            return <EmptyState icon={Heart} title="No past challenges yet" description="Finish today's challenge and your history will start filling up." />
          }
          return (
            <ul className="space-y-2">
              {items.map((item) => {
                const e = buildHistoryEntry(item.daily, item.challenge, item.completions, userId, partnerId)
                return (
                  <li key={e.id}>
                    <Card>
                      <CardContent className="flex items-center gap-3 p-4">
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-2 font-medium">
                            <span className="truncate">{e.title}</span>
                            {e.isSpecial && <Badge className="shrink-0">Special</Badge>}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {new Date(`${e.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1 text-xs">
                          <span className={cn(e.mine ? 'text-success' : 'text-muted-foreground')}>You {e.mine ? '✓' : '—'}</span>
                          <span className={cn(e.partner ? 'text-success' : 'text-muted-foreground')}>
                            {partnerName} {e.partner ? '✓' : '—'}
                          </span>
                        </div>
                        <Badge variant={e.both ? 'default' : 'muted'} className="shrink-0">
                          {e.both ? `+${e.earned}` : '0'}
                        </Badge>
                      </CardContent>
                    </Card>
                  </li>
                )
              })}
            </ul>
          )
        })()
      )}
    </section>
  )
}
