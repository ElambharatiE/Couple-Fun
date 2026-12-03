import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarHeart, Check, Coins, Flame, Heart, MessageCircleHeart, Sparkles, Target, TrendingUp } from 'lucide-react'
import { Avatar, Progress } from '@/components/ui/controls'
import { Button } from '@/components/ui/button'
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from '@/components/ui/card'
import { EmptyState, ErrorState } from '@/components/common/common'
import { useAuth } from '@/providers/AuthProvider'
import { useActiveCouple, useCouple } from '@/providers/CoupleProvider'
import { usePresence } from '@/providers/PresenceProvider'
import { useAvatarUrl } from '@/hooks/useSignedUrl'
import { getSupabase } from '@/lib/supabase'
import { formatPoints } from '@/lib/utils'
import { NAV_ITEMS } from '@/routes/nav'
import { fetchCalendarEvents, fetchDailyChallengeSummary, fetchMessageSummary, fetchOnThisDay } from './api'
import { daysBetween, formatShortDate, nextOccurrence, relativeDays, todayIn } from './dates'

const QUICK_ACTIONS = ['/app/chat', '/app/games', '/app/challenges', '/app/drawing', '/app/memories', '/app/assistant']

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

function useDashboardRealtime(coupleId: string) {
  const queryClient = useQueryClient()
  useEffect(() => {
    const supabase = getSupabase()
    const refresh = (key: string) => () => void queryClient.invalidateQueries({ queryKey: [key, coupleId] })
    const channel = supabase
      .channel(`dashboard:${coupleId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `couple_id=eq.${coupleId}` }, refresh('dashboard-messages'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'challenge_completions', filter: `couple_id=eq.${coupleId}` }, refresh('dashboard-challenge'))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'calendar_events', filter: `couple_id=eq.${coupleId}` }, refresh('dashboard-events'))
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [coupleId, queryClient])
}

function Stat({ icon: Icon, label, value, hint }: { icon: typeof Coins; label: string; value: string; hint?: string }) {
  return (
    <Card className="flex items-center gap-4 p-4">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="truncate font-display text-xl font-semibold">{value}</p>
        {hint && <p className="truncate text-xs text-muted-foreground">{hint}</p>}
      </div>
    </Card>
  )
}

function WidgetCard({ title, icon: Icon, to, cta, children }: { title: string; icon: typeof Coins; to: string; cta: string; children: React.ReactNode }) {
  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="h-4 w-4 text-primary" aria-hidden /> {title}
        </CardTitle>
        <Button asChild variant="ghost" size="sm">
          <Link to={to}>{cta}</Link>
        </Button>
      </CardHeader>
      <CardContent className="flex-1">{children}</CardContent>
    </Card>
  )
}

function ChallengeWidget({ coupleId, userId }: { coupleId: string; userId: string }) {
  const q = useQuery({ queryKey: ['dashboard-challenge', coupleId], queryFn: fetchDailyChallengeSummary })
  return (
    <WidgetCard title="Today's challenge" icon={Target} to="/app/challenges" cta="Open">
      {q.isLoading ? (
        <Skeleton className="h-16" />
      ) : q.error || !q.data ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Challenge unavailable" />
      ) : (
        <div className="space-y-3">
          <p className="font-medium">{q.data.challenge.title}</p>
          <p className="line-clamp-2 text-sm text-muted-foreground">{q.data.challenge.prompt}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={q.data.completions.some((c) => c.user_id === userId) ? 'default' : 'secondary'}>
              {q.data.completions.some((c) => c.user_id === userId) && <Check className="h-3 w-3" />} You
            </Badge>
            <Badge variant={q.data.completions.some((c) => c.user_id !== userId) ? 'default' : 'secondary'}>
              {q.data.completions.some((c) => c.user_id !== userId) && <Check className="h-3 w-3" />} Partner
            </Badge>
            <Badge variant="secondary">+{q.data.challenge.points} pts</Badge>
          </div>
        </div>
      )}
    </WidgetCard>
  )
}

function MessagesWidget({ coupleId, userId, partnerName }: { coupleId: string; userId: string; partnerName: string }) {
  const q = useQuery({ queryKey: ['dashboard-messages', coupleId], queryFn: () => fetchMessageSummary(coupleId, userId) })
  const last = q.data?.last
  const preview = !last ? null : last.body?.trim() || (last.gif_url ? 'Sent a GIF' : last.kind === 'voice' ? 'Sent a voice note' : 'Sent media')
  return (
    <WidgetCard title="Messages" icon={MessageCircleHeart} to="/app/chat" cta="Open chat">
      {q.isLoading ? (
        <Skeleton className="h-16" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Messages unavailable" />
      ) : !last ? (
        <p className="text-sm text-muted-foreground">No messages yet. Say something sweet to {partnerName}.</p>
      ) : (
        <div className="space-y-2">
          {q.data && q.data.unread > 0 && <Badge>{q.data.unread >= 100 ? '99+' : q.data.unread} unread</Badge>}
          <p className="line-clamp-2 text-sm">
            <span className="font-medium">{last.sender_id === userId ? 'You' : partnerName}: </span>
            {preview}
          </p>
        </div>
      )}
    </WidgetCard>
  )
}

function EventsWidget({ coupleId, today }: { coupleId: string; today: string }) {
  const q = useQuery({ queryKey: ['dashboard-events', coupleId], queryFn: () => fetchCalendarEvents(coupleId) })
  const upcoming = (q.data ?? [])
    .map((e) => ({ e, date: nextOccurrence(e.event_date, e.recurs_yearly, today) }))
    .filter((x): x is { e: (typeof x)['e']; date: string } => x.date !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4)
  return (
    <WidgetCard title="Coming up" icon={CalendarHeart} to="/app/calendar" cta="Calendar">
      {q.isLoading ? (
        <Skeleton className="h-16" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Calendar unavailable" />
      ) : upcoming.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing planned yet. Add an anniversary or a date night.</p>
      ) : (
        <ul className="space-y-2">
          {upcoming.map(({ e, date }) => (
            <li key={e.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate font-medium">{e.title}</span>
              <span className="shrink-0 text-muted-foreground">
                {relativeDays(daysBetween(today, date))} · {formatShortDate(date)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </WidgetCard>
  )
}

function OnThisDayWidget({ coupleId, today }: { coupleId: string; today: string }) {
  const q = useQuery({ queryKey: ['dashboard-on-this-day', coupleId, today], queryFn: () => fetchOnThisDay(coupleId, today) })
  return (
    <WidgetCard title="On this day" icon={Sparkles} to="/app/memories" cta="Memories">
      {q.isLoading ? (
        <Skeleton className="h-16" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Memories unavailable" />
      ) : !q.data?.length ? (
        <p className="text-sm text-muted-foreground">No memories from this day in past years. Save one today and it will come back to you.</p>
      ) : (
        <ul className="space-y-2">
          {q.data.slice(0, 3).map((m) => (
            <li key={m.id} className="text-sm">
              <span className="font-medium">{m.title}</span>
              <span className="ml-2 text-muted-foreground">{today.slice(0, 4) > m.memory_date.slice(0, 4) ? `${Number(today.slice(0, 4)) - Number(m.memory_date.slice(0, 4))}y ago` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </WidgetCard>
  )
}

export default function DashboardPage() {
  const { profile } = useAuth()
  const { coupleId, couple, partner, userId } = useActiveCouple()
  const { points, streak, level } = useCouple()
  const { partnerOnline } = usePresence()
  const partnerAvatar = useAvatarUrl(partner?.avatar_path)
  useDashboardRealtime(coupleId)

  const today = todayIn(couple.timezone)
  const since = couple.relationship_start_date ?? couple.connected_at?.slice(0, 10) ?? null
  const daysTogether = since ? Math.max(0, daysBetween(since, today)) : null
  const partnerName = partner?.display_name ?? 'your partner'
  const actions = QUICK_ACTIONS.map((to) => NAV_ITEMS.find((n) => n.to === to)).filter((n): n is (typeof NAV_ITEMS)[number] => Boolean(n))

  return (
    <div className="page-container space-y-6">
      <section className="gradient-hero overflow-hidden rounded-3xl border p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-5">
          <Avatar name={partner?.display_name} src={partnerAvatar} size="xl" online={partnerOnline} />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted-foreground">
              {greeting()}, {profile?.display_name ?? 'love'}
            </p>
            <h1 className="truncate font-display text-2xl font-semibold sm:text-3xl">{couple.nickname ?? `You & ${partnerName}`}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{partner ? (partnerOnline ? `${partnerName} is online now` : `${partnerName} is offline`) : 'Connected'}</p>
          </div>
          <div className="text-right">
            <p className="flex items-center justify-end gap-2 font-display text-4xl font-semibold text-gradient">
              <Heart className="h-7 w-7 fill-primary text-primary" aria-hidden /> {daysTogether ?? '–'}
            </p>
            <p className="text-sm text-muted-foreground">{daysTogether === null ? 'Add your start date in settings' : 'days together'}</p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3" aria-label="Your progress">
        <Stat icon={Coins} label="Love Points" value={formatPoints(points?.balance ?? 0)} hint={`${formatPoints(points?.lifetime_earned ?? 0)} earned in total`} />
        <Card className="p-4">
          <div className="flex items-center gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <TrendingUp className="h-5 w-5" aria-hidden />
            </span>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Level {level.level}</p>
              <p className="font-display text-xl font-semibold">{level.name}</p>
            </div>
          </div>
          <Progress value={level.progress} className="mt-3" aria-label="Progress to next level" />
          <p className="mt-1 text-xs text-muted-foreground">{level.next ? `${formatPoints(level.next - (points?.lifetime_earned ?? 0))} points to next level` : 'Highest level reached'}</p>
        </Card>
        <Stat icon={Flame} label="Love streak" value={`${streak?.current_streak ?? 0} day${streak?.current_streak === 1 ? '' : 's'}`} hint={`Longest: ${streak?.longest_streak ?? 0}`} />
      </section>

      <section className="grid gap-4 md:grid-cols-2" aria-label="Today">
        <ChallengeWidget coupleId={coupleId} userId={userId} />
        <MessagesWidget coupleId={coupleId} userId={userId} partnerName={partnerName} />
        <EventsWidget coupleId={coupleId} today={today} />
        <OnThisDayWidget coupleId={coupleId} today={today} />
      </section>

      <section aria-label="Quick actions">
        <h2 className="mb-3 font-display text-lg font-semibold">Quick actions</h2>
        {actions.length === 0 ? (
          <EmptyState title="No shortcuts available" />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {actions.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} className="glass flex flex-col items-center gap-2 rounded-2xl p-4 text-center text-sm font-medium transition hover:-translate-y-0.5 hover:shadow-soft">
                <Icon className="h-6 w-6 text-primary" aria-hidden />
                {label}
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
