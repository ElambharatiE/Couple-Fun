import type { Json, NotificationsRow } from '@/types/database'

export type NotificationType = NotificationsRow['type']
export type NotificationFilter = 'all' | 'unread'

export const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  new_message: 'Message',
  partner_online: 'Partner online',
  new_challenge: 'Daily challenge',
  challenge_completed: 'Challenge',
  reward_request: 'Reward request',
  reward_update: 'Reward',
  wishlist_update: 'Wishlist',
  upcoming_anniversary: 'Anniversary',
  memory_reminder: 'Memory',
  game_invitation: 'Game',
  ai_agreement: 'Agreement',
  achievement: 'Achievement',
  partner_connected: 'Connected',
  system: 'Update',
}

function dataString(data: Json, key: string): string | null {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const value = data[key]
    if (typeof value === 'string' && value.length > 0) return value
  }
  return null
}

const SLUG = /^[a-z0-9-]{1,64}$/

/** Where tapping a notification should go. Falls back to the dashboard for unknown types. */
export function notificationRoute(n: Pick<NotificationsRow, 'type' | 'data'>): string {
  switch (n.type) {
    case 'new_message':
    case 'partner_online':
      return '/app/chat'
    case 'new_challenge':
    case 'challenge_completed':
      return '/app/challenges'
    case 'reward_request':
    case 'reward_update':
      return '/app/rewards'
    case 'wishlist_update':
      return '/app/wishlist'
    case 'upcoming_anniversary':
      return '/app/calendar'
    case 'memory_reminder':
      // Calendar reminders carry an event_id; the "On this day" digest does not.
      return dataString(n.data, 'event_id') ? '/app/calendar' : '/app/memories'
    case 'game_invitation': {
      const game = dataString(n.data, 'game')
      return game && SLUG.test(game) ? `/app/games/${game}` : '/app/games'
    }
    case 'ai_agreement':
      return '/app/mediator'
    case 'achievement':
      return '/app/achievements'
    case 'system':
      // The only system notification that carries a session is a Love Mediator invitation.
      return dataString(n.data, 'session_id') ? '/app/mediator' : '/app'
    default:
      return '/app'
  }
}

export function filterNotifications<T extends Pick<NotificationsRow, 'read_at'>>(list: T[], filter: NotificationFilter): T[] {
  return filter === 'unread' ? list.filter((n) => !n.read_at) : list
}

export function dayBucket(iso: string, now: Date = new Date()): 'Today' | 'Yesterday' | 'Earlier' {
  const d = new Date(iso)
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000)
  if (diffDays <= 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return 'Earlier'
}

export function groupByDay<T extends Pick<NotificationsRow, 'created_at'>>(list: T[], now: Date = new Date()): { label: string; items: T[] }[] {
  const order = ['Today', 'Yesterday', 'Earlier']
  const groups = new Map<string, T[]>()
  for (const item of list) {
    const label = dayBucket(item.created_at, now)
    groups.set(label, [...(groups.get(label) ?? []), item])
  }
  return order.filter((l) => groups.has(l)).map((label) => ({ label, items: groups.get(label) ?? [] }))
}
