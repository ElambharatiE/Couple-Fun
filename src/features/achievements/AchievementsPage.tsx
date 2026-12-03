import { useEffect, useMemo, useRef, type ComponentType, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Award, Camera, Flame, Gamepad2, Gift, HeartHandshake, Images, Lock, Map as MapIcon, Palette, Scale, Trophy, type LucideProps } from 'lucide-react'
import { Badge, Card, CardContent, Skeleton } from '@/components/ui/card'
import { Progress } from '@/components/ui/controls'
import { EmptyState, ErrorState, PageHeader } from '@/components/common/common'
import { useActiveCouple, useCouple } from '@/providers/CoupleProvider'
import { getSupabase } from '@/lib/supabase'
import { celebrate } from '@/lib/celebrate'
import { cn } from '@/lib/utils'
import { fetchAchievementStats, fetchAchievements, fetchCoupleAchievements, type AchievementRow } from '@/api/achievements'
import { useCoupleTableSync } from '@/features/points/useCoupleTableSync'
import { achievementProgress, EMPTY_STATS, isFreshUnlock, splitAchievements } from './achievementLogic'

const ICONS: Record<string, ComponentType<LucideProps>> = {
  'heart-handshake': HeartHandshake,
  camera: Camera,
  'gamepad-2': Gamepad2,
  flame: Flame,
  palette: Palette,
  images: Images,
  gift: Gift,
  scale: Scale,
  map: MapIcon,
  award: Award,
}

export default function AchievementsPage() {
  const { coupleId, userId } = useActiveCouple()
  const { streak } = useCouple()
  const queryClient = useQueryClient()
  const longestStreak = streak?.longest_streak ?? 0

  const catalog = useQuery({ queryKey: ['achievements'], queryFn: fetchAchievements, staleTime: 5 * 60_000 })
  // `couple_achievements` is not in the realtime publication, so unlocks are detected by refetching whenever
  // something that can unlock one changes, on notification inserts, and on a slow poll as a safety net.
  const unlockedQuery = useQuery({
    queryKey: ['couple-achievements', coupleId],
    queryFn: () => fetchCoupleAchievements(coupleId),
    refetchInterval: 30_000,
  })
  const stats = useQuery({
    queryKey: ['achievement-stats', coupleId, longestStreak],
    queryFn: () => fetchAchievementStats(coupleId, longestStreak),
    staleTime: 15_000,
  })

  useCoupleTableSync(coupleId, 'achievements', ['love_points', 'game_sessions', 'reward_redemptions', 'love_streaks'], [
    ['couple-achievements', coupleId],
    ['achievement-stats', coupleId],
  ])

  useEffect(() => {
    const supabase = getSupabase()
    const channel = supabase
      .channel(`achievement-notifications:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => {
        void queryClient.invalidateQueries({ queryKey: ['couple-achievements', coupleId] })
      })
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [userId, coupleId, queryClient])

  const unlockedAt = useMemo(() => new Map((unlockedQuery.data ?? []).map((u) => [u.achievement_slug, u.unlocked_at])), [unlockedQuery.data])

  const openedAt = useRef(Date.now())
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!unlockedQuery.data || !catalog.data) return
    if (seen.current === null) {
      // First load: everything already unlocked is old news.
      seen.current = new Set(unlockedQuery.data.map((u) => u.achievement_slug))
      return
    }
    for (const u of unlockedQuery.data) {
      if (!isFreshUnlock(u.unlocked_at, openedAt.current, seen.current, u.achievement_slug)) continue
      seen.current.add(u.achievement_slug)
      const a = catalog.data.find((c) => c.slug === u.achievement_slug)
      toast.success(`Achievement unlocked: ${a?.title ?? u.achievement_slug} 🏆`, { description: a?.description })
      celebrate('big')
    }
  }, [unlockedQuery.data, catalog.data])

  const loading = catalog.isLoading || unlockedQuery.isLoading
  const error = catalog.error ?? unlockedQuery.error
  const { unlocked, locked } = splitAchievements(catalog.data ?? [], unlockedAt)
  const total = (catalog.data ?? []).length
  const percent = total === 0 ? 0 : Math.round((unlocked.length / total) * 100)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Achievements" description="Milestones you unlock together as your love story grows." icon={Trophy} />

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-36 rounded-3xl" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={() => void Promise.all([catalog.refetch(), unlockedQuery.refetch()])} />
      ) : total === 0 ? (
        <EmptyState icon={Trophy} title="No achievements yet" description="Check back soon." />
      ) : (
        <>
          <Card className="animate-fade-in">
            <CardContent className="space-y-2 p-5">
              <div className="flex items-baseline justify-between">
                <p className="font-semibold">
                  {unlocked.length} of {total} unlocked
                </p>
                <span className="text-sm text-muted-foreground tabular-nums">{percent}%</span>
              </div>
              <Progress value={percent} aria-label="Achievements unlocked" />
            </CardContent>
          </Card>

          {unlocked.length > 0 && (
            <Section title="Unlocked">
              {unlocked.map((a) => (
                <AchievementCard key={a.slug} achievement={a} unlockedAt={unlockedAt.get(a.slug)} />
              ))}
            </Section>
          )}
          {locked.length > 0 && (
            <Section title="Still to unlock">
              {locked.map((a) => (
                <AchievementCard key={a.slug} achievement={a} stats={stats.data ?? EMPTY_STATS} hasStats={Boolean(stats.data)} />
              ))}
            </Section>
          )}
        </>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = `section-${title.replace(/\s+/g, '-').toLowerCase()}`
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      <ul className="grid gap-4 sm:grid-cols-2">{children}</ul>
    </section>
  )
}

function AchievementCard({
  achievement,
  unlockedAt,
  stats,
  hasStats,
}: {
  achievement: AchievementRow
  unlockedAt?: string
  stats?: Parameters<typeof achievementProgress>[1]
  hasStats?: boolean
}) {
  const Icon = ICONS[achievement.icon] ?? Award
  const done = unlockedAt !== undefined
  const progress = !done && stats && hasStats ? achievementProgress(achievement.slug, stats) : null
  return (
    <li>
      <Card className={cn('h-full transition-shadow', done ? 'border-primary/40 shadow-glow' : 'opacity-90')}>
        <CardContent className="flex h-full gap-4 p-4">
          <span
            className={cn(
              'flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl',
              done ? 'bg-gradient-to-br from-brand-blush to-brand-lavender text-brand-burgundy' : 'bg-muted text-muted-foreground',
            )}
          >
            {done ? <Icon className="h-7 w-7" aria-hidden /> : <Lock className="h-6 w-6" aria-hidden />}
          </span>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">{achievement.title}</h3>
              {done && <Badge variant="success">Unlocked</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">{achievement.description}</p>
            {done && unlockedAt && (
              <p className="text-xs text-muted-foreground">
                {new Date(unlockedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
              </p>
            )}
            {progress && (
              <div className="space-y-1">
                <Progress value={progress.percent} aria-label={`${achievement.title} progress`} />
                <p className="text-xs text-muted-foreground">{progress.label}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </li>
  )
}
