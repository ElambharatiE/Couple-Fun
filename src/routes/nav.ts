import {
  Award, Bell, BookHeart, Bot, CalendarHeart, Clapperboard, Coins, Gamepad2, Gift, Heart, House, Images, MessageCircleHeart,
  Music, NotebookPen, Palette, Scale, Settings, Target, type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  group: 'Together' | 'Play' | 'Memories' | 'Plan' | 'Insight'
  end?: boolean
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/app', label: 'Home', icon: House, group: 'Together', end: true },
  { to: '/app/chat', label: 'Chat', icon: MessageCircleHeart, group: 'Together' },
  { to: '/app/drawing', label: 'Draw Together', icon: Palette, group: 'Together' },
  { to: '/app/listen', label: 'Listen Together', icon: Music, group: 'Together' },
  { to: '/app/watch', label: 'Watch Together', icon: Clapperboard, group: 'Together' },
  { to: '/app/games', label: 'Games Hub', icon: Gamepad2, group: 'Play' },
  { to: '/app/challenges', label: 'Daily Challenge', icon: Target, group: 'Play' },
  { to: '/app/points', label: 'Love Points', icon: Coins, group: 'Play' },
  { to: '/app/rewards', label: 'Reward Shop', icon: Gift, group: 'Play' },
  { to: '/app/achievements', label: 'Achievements', icon: Award, group: 'Play' },
  { to: '/app/memories', label: 'Memories', icon: Images, group: 'Memories' },
  { to: '/app/journal', label: 'Journal', icon: NotebookPen, group: 'Memories' },
  { to: '/app/scrapbook', label: 'Scrapbook', icon: BookHeart, group: 'Memories' },
  { to: '/app/calendar', label: 'Calendar', icon: CalendarHeart, group: 'Plan' },
  { to: '/app/wishlist', label: 'Wishlists', icon: Heart, group: 'Plan' },
  { to: '/app/mediator', label: 'Love Mediator', icon: Scale, group: 'Insight' },
  { to: '/app/assistant', label: 'Romantic Assistant', icon: Bot, group: 'Insight' },
]

export const FOOTER_NAV: NavItem[] = [
  { to: '/app/notifications', label: 'Notifications', icon: Bell, group: 'Together' },
  { to: '/app/settings', label: 'Settings', icon: Settings, group: 'Together' },
]

export const MOBILE_PRIMARY: NavItem[] = [
  NAV_ITEMS[0],
  NAV_ITEMS[1],
  NAV_ITEMS.find((n) => n.to === '/app/games') as NavItem,
  NAV_ITEMS.find((n) => n.to === '/app/memories') as NavItem,
]

export const NAV_GROUPS: NavItem['group'][] = ['Together', 'Play', 'Memories', 'Plan', 'Insight']
