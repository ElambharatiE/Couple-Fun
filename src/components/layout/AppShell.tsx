import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Bell, LogOut, Menu, Moon, Sun, Heart } from 'lucide-react'
import { toast } from 'sonner'
import { cn, formatPoints } from '@/lib/utils'
import { Logo } from '@/components/common/common'
import { Avatar, Progress } from '@/components/ui/controls'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/overlays'
import { FOOTER_NAV, MOBILE_PRIMARY, NAV_GROUPS, NAV_ITEMS, type NavItem } from '@/routes/nav'
import { useAuth } from '@/providers/AuthProvider'
import { useCouple } from '@/providers/CoupleProvider'
import { usePresence } from '@/providers/PresenceProvider'
import { useTheme } from '@/providers/ThemeProvider'
import { useAvatarUrl } from '@/hooks/useSignedUrl'
import { useNotificationRealtime, useNotifications } from '@/hooks/useNotifications'
import { CallHost } from '@/features/calls/CallHost'
import { errorMessage } from '@/lib/utils'

function NavEntry({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
          isActive ? 'bg-primary text-primary-foreground shadow-soft' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        )
      }
    >
      <item.icon className="h-4 w-4" aria-hidden />
      {item.label}
    </NavLink>
  )
}

export function NotificationBell() {
  const { unread } = useNotifications()
  return (
    <Button asChild variant="ghost" size="icon" className="relative" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
      <Link to="/app/notifications">
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </Link>
    </Button>
  )
}

function ThemeToggle() {
  const { resolved, setTheme } = useTheme()
  return (
    <Button variant="ghost" size="icon" aria-label="Toggle dark mode" onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')}>
      {resolved === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </Button>
  )
}

function CoupleCard() {
  const { partner, points, level, couple } = useCouple()
  const { partnerOnline, partnerTyping } = usePresence()
  const avatar = useAvatarUrl(partner?.avatar_path)
  return (
    <div className="glass rounded-2xl p-3">
      <div className="flex items-center gap-3">
        <Avatar name={partner?.display_name} src={avatar} online={partnerOnline} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{couple?.nickname ?? partner?.display_name ?? 'Your partner'}</p>
          <p className="truncate text-xs text-muted-foreground">{partnerTyping ? 'typing…' : partnerOnline ? 'Online now' : 'Offline'}</p>
        </div>
      </div>
      <div className="mt-3 space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium">
            Lv {level.level} · {level.name}
          </span>
          <span className="text-muted-foreground">{formatPoints(points?.balance ?? 0)} pts</span>
        </div>
        <Progress value={level.progress} aria-label="Level progress" />
      </div>
    </div>
  )
}

export function AppShell() {
  const { signOut, profile } = useAuth()
  const { pathname } = useLocation()
  const [moreOpen, setMoreOpen] = useState(false)
  useNotificationRealtime()
  const myAvatar = useAvatarUrl(profile?.avatar_path)
  const isChat = pathname.startsWith('/app/chat')

  async function logout() {
    try {
      await signOut()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="gradient-hero min-h-dvh">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col gap-4 border-r bg-card/60 p-4 backdrop-blur-xl md:flex">
        <Logo />
        <CoupleCard />
        <nav aria-label="Main" className="-mr-2 flex-1 space-y-4 overflow-y-auto pr-2">
          {NAV_GROUPS.map((g) => (
            <div key={g} className="space-y-1">
              <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">{g}</p>
              {NAV_ITEMS.filter((n) => n.group === g).map((n) => (
                <NavEntry key={n.to} item={n} />
              ))}
            </div>
          ))}
        </nav>
        <div className="space-y-1 border-t pt-3">
          {FOOTER_NAV.map((n) => (
            <NavEntry key={n.to} item={n} />
          ))}
          <div className="flex items-center justify-between px-1 pt-2">
            <div className="flex min-w-0 items-center gap-2">
              <Avatar size="sm" name={profile?.display_name} src={myAvatar} />
              <span className="truncate text-sm">{profile?.display_name}</span>
            </div>
            <div className="flex">
              <ThemeToggle />
              <Button variant="ghost" size="icon" aria-label="Log out" onClick={logout}>
                <LogOut className="h-5 w-5" />
              </Button>
            </div>
          </div>
        </div>
      </aside>

      <div className="md:pl-64">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b bg-background/70 px-4 py-2 backdrop-blur-xl md:hidden">
          <Logo />
          <div className="flex items-center">
            <ThemeToggle />
            <NotificationBell />
          </div>
        </header>
        <div className="hidden items-center justify-end gap-1 px-6 pt-4 md:flex">
          <NotificationBell />
        </div>
        <main id="main" className={cn(isChat ? 'mx-auto w-full max-w-6xl px-0 pb-16 sm:px-6 md:pb-6' : 'page-container')}>
          <Outlet />
        </main>
      </div>

      <nav aria-label="Primary" className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t bg-card/90 backdrop-blur-xl md:hidden">
        <ul className="mx-auto flex max-w-md items-stretch justify-around">
          {MOBILE_PRIMARY.map((n) => (
            <li key={n.to} className="flex-1">
              <NavLink
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cn('flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium', isActive ? 'text-primary' : 'text-muted-foreground')
                }
              >
                <n.icon className="h-5 w-5" aria-hidden />
                {n.label}
              </NavLink>
            </li>
          ))}
          <li className="flex-1">
            <button type="button" onClick={() => setMoreOpen(true)} className="flex w-full flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground">
              <Menu className="h-5 w-5" aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>

      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent className="max-h-[85dvh]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Heart className="h-5 w-5 text-primary" fill="currentColor" /> Everything
            </DialogTitle>
          </DialogHeader>
          <CoupleCard />
          <div className="grid grid-cols-2 gap-2">
            {[...NAV_ITEMS, ...FOOTER_NAV].map((n) => (
              <NavEntry key={n.to} item={n} onNavigate={() => setMoreOpen(false)} />
            ))}
          </div>
          <Button variant="outline" onClick={logout}>
            <LogOut /> Log out
          </Button>
        </DialogContent>
      </Dialog>

      <CallHost />
    </div>
  )
}
