import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Coins, Flame, Info, Sparkles, TrendingDown, TrendingUp } from 'lucide-react'
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Progress, Tabs, TabsList, TabsTrigger } from '@/components/ui/controls'
import { PageHeader, EmptyState, ErrorState } from '@/components/common/common'
import { useActiveCouple, useCouple } from '@/providers/CoupleProvider'
import { LEVELS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import { fetchLedgerPage } from '@/api/points'
import { useStreakSummary } from './hooks'
import { useCoupleTableSync } from './useCoupleTableSync'
import { LEDGER_FILTERS, SPENDING_NOTE, WAYS_TO_EARN, formatSigned, levelProgressText, reasonInfo, totalsOf, type LedgerFilter } from './pointsLogic'

export default function PointsPage() {
  const { coupleId } = useActiveCouple()
  useCoupleTableSync(coupleId, 'points-page', ['point_transactions', 'love_points'], [['point-transactions', coupleId]])
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Love Points" description="Everything you've earned together — and how to earn more." />
      <SummaryCard />
      <Ledger />
      <WaysToEarn />
    </div>
  )
}

function SummaryCard() {
  const { points, level } = useCouple()
  const streak = useStreakSummary()
  const lifetime = points?.lifetime_earned ?? 0
  const nextLevel = LEVELS.find((l) => l.min > level.min) ?? null
  const currentStreak = streak.data?.current ?? 0

  return (
    <Card className="overflow-hidden animate-fade-in">
      <div className="bg-gradient-to-br from-brand-blush/80 to-brand-lavender/60 p-6 text-center dark:from-brand-burgundy/40 dark:to-brand-lavender/20">
        <p className="text-sm font-medium uppercase tracking-wide text-foreground/70">Your balance</p>
        <p className="mt-1 flex items-center justify-center gap-2 font-display text-5xl font-bold tabular-nums" aria-label={`${points?.balance ?? 0} Love Points`}>
          <Coins className="h-9 w-9 text-primary" aria-hidden />
          {(points?.balance ?? 0).toLocaleString()}
        </p>
        <p className="mt-1 text-sm text-foreground/70">{lifetime.toLocaleString()} earned all-time</p>
      </div>
      <CardContent className="space-y-5 p-5 sm:p-6">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="flex items-center gap-2 font-semibold">
              <Badge>Level {level.level}</Badge> {level.name}
            </p>
            {nextLevel && <span className="text-xs text-muted-foreground">Next: {nextLevel.name}</span>}
          </div>
          <Progress value={level.progress} aria-label="Level progress" />
          <p className="text-sm text-muted-foreground">{levelProgressText(lifetime, nextLevel)}</p>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-secondary/60 p-4">
          <Flame className={cn('h-8 w-8', currentStreak > 0 ? 'text-orange-500' : 'text-muted-foreground')} aria-hidden />
          <div>
            <p className="font-semibold tabular-nums">
              {currentStreak}-day streak
              {streak.data && streak.data.longest > currentStreak ? <span className="font-normal text-muted-foreground"> · best {streak.data.longest}</span> : null}
            </p>
            <p className="text-xs text-muted-foreground">Bonus points at 7, 30 and 100 days.</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function Ledger() {
  const { coupleId } = useActiveCouple()
  const [filter, setFilter] = useState<LedgerFilter>('all')
  const query = useInfiniteQuery({
    queryKey: ['point-transactions', coupleId, filter],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchLedgerPage(coupleId, pageParam, filter),
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length : undefined),
  })
  const rows = query.data?.pages.flatMap((p) => p.rows) ?? []
  const totals = totalsOf(rows)

  return (
    <section aria-labelledby="ledger-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ledger-heading" className="text-lg font-semibold">
          History
        </h2>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as LedgerFilter)}>
          <TabsList aria-label="Filter transactions">
            {LEDGER_FILTERS.map((f) => (
              <TabsTrigger key={f.value} value={f.value}>
                {f.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {query.isLoading ? (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-2xl" />
          ))}
        </div>
      ) : query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title={filter === 'spent' ? 'Nothing spent yet' : filter === 'earned' ? 'Nothing earned yet' : 'No points yet'}
          description="Complete the daily challenge or play a game together to get started."
        />
      ) : (
        <>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            Showing {rows.length} {rows.length === 1 ? 'entry' : 'entries'}
            {filter === 'all' ? ` · +${totals.earned} earned, −${totals.spent} spent` : ''}
          </p>
          <ul className="space-y-2">
            {rows.map((r) => {
              const info = reasonInfo(r.reason)
              const positive = r.amount > 0
              return (
                <li key={r.id}>
                  <Card>
                    <CardContent className="flex items-center gap-3 p-4">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent text-xl" aria-hidden>
                        {info.emoji}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{info.label}</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(r.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                        </p>
                      </div>
                      <span className={cn('flex items-center gap-1 text-lg font-bold tabular-nums', positive ? 'text-success' : 'text-destructive')}>
                        {positive ? <TrendingUp className="h-4 w-4" aria-hidden /> : <TrendingDown className="h-4 w-4" aria-hidden />}
                        {formatSigned(r.amount)}
                        <span className="sr-only"> points</span>
                      </span>
                    </CardContent>
                  </Card>
                </li>
              )
            })}
          </ul>
          {query.hasNextPage && (
            <Button variant="outline" className="w-full" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              Load more
            </Button>
          )}
        </>
      )}
    </section>
  )
}

function WaysToEarn() {
  return (
    <section aria-labelledby="earn-heading" className="space-y-3">
      <h2 id="earn-heading" className="text-lg font-semibold">
        Ways to earn
      </h2>
      <Card>
        <CardHeader className="pb-0">
          <CardTitle className="flex items-start gap-2 text-sm font-normal text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {SPENDING_NOTE}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <ul className="divide-y">
            {WAYS_TO_EARN.map((w) => (
              <li key={w.title} className="flex items-start gap-3 p-4">
                <span className="text-2xl" aria-hidden>
                  {w.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{w.title}</p>
                  <p className="text-sm text-muted-foreground">{w.detail}</p>
                </div>
                <Badge className="shrink-0">{w.points}</Badge>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </section>
  )
}
