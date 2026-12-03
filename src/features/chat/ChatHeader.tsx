import { formatDistanceToNow } from 'date-fns'
import { Phone, Search, Video } from 'lucide-react'
import { Avatar } from '@/components/ui/controls'
import { useAvatarUrl } from '@/hooks/useSignedUrl'
import { useCouple } from '@/providers/CoupleProvider'
import { usePresence } from '@/providers/PresenceProvider'
import { isBusy } from '@/features/calls/callMachine'
import { startCall } from '@/features/calls/callController'
import { useCallState } from '@/features/calls/useCallState'
import { cn } from '@/lib/utils'

interface Props {
  searchOpen: boolean
  onToggleSearch: () => void
  callsDisabled: boolean
}

export function ChatHeader({ searchOpen, onToggleSearch, callsDisabled }: Props) {
  const { partner } = useCouple()
  const { partnerOnline, partnerTyping } = usePresence()
  const call = useCallState()
  const avatar = useAvatarUrl(partner?.avatar_path)
  const name = partner?.display_name ?? 'Your person'
  const busy = isBusy(call.phase)

  let status = ''
  if (partnerTyping) status = 'typing…'
  else if (partnerOnline) status = 'Online'
  else if (partner?.show_online_status && partner.last_seen_at) status = `Last seen ${formatDistanceToNow(new Date(partner.last_seen_at), { addSuffix: true })}`

  const iconBtn = 'flex h-10 w-10 items-center justify-center rounded-full outline-none transition hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40'
  const callTitle = callsDisabled ? 'Calls are unavailable while this person is blocked' : busy ? 'You are already in a call' : undefined

  return (
    <header className="flex items-center gap-3 border-b bg-card/80 px-3 py-2 backdrop-blur">
      <Avatar name={name} src={avatar} size="md" online={partnerOnline} />
      <div className="min-w-0 flex-1">
        <h1 className="truncate font-display text-base font-semibold leading-tight">{name}</h1>
        <p className={cn('truncate text-xs', partnerTyping || partnerOnline ? 'text-primary' : 'text-muted-foreground')} aria-live="polite">
          {status || '\u00a0'}
        </p>
      </div>
      <button type="button" className={cn(iconBtn, searchOpen && 'bg-accent')} onClick={onToggleSearch} aria-label="Search messages" aria-pressed={searchOpen}>
        <Search className="h-5 w-5" />
      </button>
      <button type="button" className={iconBtn} disabled={callsDisabled || busy} title={callTitle} onClick={() => void startCall('voice')} aria-label="Start voice call">
        <Phone className="h-5 w-5" />
      </button>
      <button type="button" className={iconBtn} disabled={callsDisabled || busy} title={callTitle} onClick={() => void startCall('video')} aria-label="Start video call">
        <Video className="h-5 w-5" />
      </button>
    </header>
  )
}
