import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import {
  Award, Bell, BellRing, CalendarHeart, CheckCheck, Gamepad2, Gift, Heart, HeartHandshake, Images, MessageCircleHeart,
  Scale, Sparkles, Target, Trash2, Wifi, type LucideIcon,
} from 'lucide-react'
import { EmptyState, ErrorState, ListSkeleton, PageHeader } from '@/components/common/common'
import { Badge } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/controls'
import { useAuth } from '@/providers/AuthProvider'
import { useNotifications } from '@/hooks/useNotifications'
import { deleteNotification, markAllNotificationsRead, markNotificationRead } from '@/api/notifications'
import { cn, errorMessage } from '@/lib/utils'
import type { NotificationsRow } from '@/types/database'
import { filterNotifications, groupByDay, notificationRoute, NOTIFICATION_TYPE_LABELS, type NotificationFilter } from './routing'

const ICONS: Record<string, LucideIcon> = {
  new_message: MessageCircleHeart,
  partner_online: Wifi,
  new_challenge: Target,
  challenge_completed: Target,
  reward_request: Gift,
  reward_update: Gift,
  wishlist_update: Heart,
  upcoming_anniversary: CalendarHeart,
  memory_reminder: Images,
  game_invitation: Gamepad2,
  ai_agreement: Scale,
  achievement: Award,
  partner_connected: HeartHandshake,
  system: Sparkles,
}

function NotificationItem({
  n,
  busy,
  onOpen,
  onRead,
  onDelete,
}: {
  n: NotificationsRow
  busy: boolean
  onOpen: () => void
  onRead: () => void
  onDelete: () => void
}) {
  const Icon = ICONS[n.type] ?? Bell
  const unread = !n.read_at
  const when = formatDistanceToNow(new Date(n.created_at), { addSuffix: true })
  return (
    <li
      className={cn(
        'group flex items-stretch gap-1 rounded-2xl border bg-card shadow-soft transition-colors',
        unread && 'border-primary/30 bg-accent/50',
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-4 text-left"
        aria-label={`${unread ? 'Unread: ' : ''}${n.title}. Open`}
      >
        <span
          className={cn(
            'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
            unread ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground',
          )}
        >
          <Icon className="h-5 w-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className={cn('truncate text-sm', unread ? 'font-semibold' : 'font-medium')}>{n.title}</span>
            {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />}
          </span>
          {n.body && <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{n.body}</span>}
          <span className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="muted">{NOTIFICATION_TYPE_LABELS[n.type] ?? 'Update'}</Badge>
            <time dateTime={n.created_at} title={new Date(n.created_at).toLocaleString()}>
              {when}
            </time>
          </span>
        </span>
      </button>
      <div className="flex shrink-0 flex-col justify-center gap-1 pr-2">
        {unread && (
          <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Mark "${n.title}" as read`} disabled={busy} onClick={onRead}>
            <CheckCheck className="h-4 w-4" />
          </Button>
        )}
        <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive" aria-label={`Delete "${n.title}"`} disabled={busy} onClick={onDelete}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </li>
  )
}

export default function NotificationsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { notifications, unread, isLoading, error, refetch } = useNotifications()
  const [filter, setFilter] = useState<NotificationFilter>('all')
  const key = useMemo(() => ['notifications', user?.id], [user?.id])

  const patchCache = (fn: (list: NotificationsRow[]) => NotificationsRow[]) =>
    queryClient.setQueryData<NotificationsRow[]>(key, (old) => (old ? fn(old) : old))

  const refresh = () => void queryClient.invalidateQueries({ queryKey: key })

  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: (_d, id) => patchCache((l) => l.map((n) => (n.id === id ? { ...n, read_at: new Date().toISOString() } : n))),
    onError: (e) => {
      toast.error(errorMessage(e))
      refresh()
    },
  })
  const markAll = useMutation({
    mutationFn: () => markAllNotificationsRead(user?.id as string),
    onSuccess: () => {
      const now = new Date().toISOString()
      patchCache((l) => l.map((n) => (n.read_at ? n : { ...n, read_at: now })))
      toast.success('All caught up')
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const remove = useMutation({
    mutationFn: (id: string) => deleteNotification(id),
    onSuccess: (_d, id) => patchCache((l) => l.filter((n) => n.id !== id)),
    onError: (e) => toast.error(errorMessage(e)),
  })

  const visible = filterNotifications(notifications, filter)
  const groups = groupByDay(visible)
  const busy = markRead.isPending || remove.isPending

  function open(n: NotificationsRow) {
    if (!n.read_at) markRead.mutate(n.id)
    navigate(notificationRoute(n))
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Notifications"
        icon={BellRing}
        description="Little nudges from your shared world. Only you can see these."
        actions={
          <Button variant="outline" onClick={() => markAll.mutate()} loading={markAll.isPending} disabled={unread === 0}>
            <CheckCheck /> Mark all read
          </Button>
        }
      />

      <Tabs value={filter} onValueChange={(v) => setFilter(v as NotificationFilter)} className="mb-4">
        <TabsList aria-label="Filter notifications">
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="unread">
            Unread
            {unread > 0 && <Badge className="ml-1">{unread}</Badge>}
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {isLoading ? (
        <ListSkeleton rows={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} title="We couldn't load your notifications" />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={filter === 'unread' ? "You're all caught up" : 'Nothing here yet'}
          description={
            filter === 'unread'
              ? 'No unread notifications. Enjoy the quiet together.'
              : 'Messages, challenges, reminders and achievements will show up here.'
          }
          action={
            filter === 'unread' && notifications.length > 0 ? (
              <Button variant="outline" onClick={() => setFilter('all')}>
                Show all
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h2 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</h2>
              <ul className="space-y-2">
                {g.items.map((n) => (
                  <NotificationItem
                    key={n.id}
                    n={n}
                    busy={busy}
                    onOpen={() => open(n)}
                    onRead={() => markRead.mutate(n.id)}
                    onDelete={() => remove.mutate(n.id)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
