import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Info, Mic, MicOff, PhoneOff, Phone, Video as VideoIcon, VideoOff } from 'lucide-react'
import { Avatar } from '@/components/ui/controls'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/overlays'
import { useAvatarUrl } from '@/hooks/useSignedUrl'
import { createCoupleChannel, removeChannel } from '@/lib/realtime'
import { getSupabase } from '@/lib/supabase'
import { fetchRingingCall } from '@/api/calls'
import { useAuth } from '@/providers/AuthProvider'
import { useCouple } from '@/providers/CoupleProvider'
import { cn } from '@/lib/utils'
import type { Row } from '@/types/database'
import { callController } from './callController'
import { endReasonLabel, formatElapsed, type CallKind, type EndReason } from './callMachine'
import { SIGNAL_EVENT, type SignalMessage } from './signaling'
import { startRingtone } from './ringtone'
import { useCallState } from './useCallState'

/** Mounted once in the app shell: wires call transport and owns the incoming/outgoing call UI. */
export function CallHost() {
  const { user } = useAuth()
  const { status, coupleId, partnerId, partner } = useCouple()
  const userId = user?.id ?? null
  const active = status === 'active' && Boolean(coupleId && partnerId && userId)

  useEffect(() => {
    if (!active || !coupleId || !partnerId || !userId) return
    const channel = createCoupleChannel(coupleId, 'call', { self: false })
    channel.on('broadcast', { event: SIGNAL_EVENT }, (msg: { payload?: unknown }) => {
      void callController.handleSignal(msg.payload)
    })
    channel.subscribe()

    const detach = callController.attach({
      coupleId,
      userId,
      partnerId,
      send: (m: SignalMessage) => {
        void channel.send({ type: 'broadcast', event: SIGNAL_EVENT, payload: m })
      },
    })

    const supabase = getSupabase()
    const sessions = supabase
      .channel(`call-sessions:${coupleId}:${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_sessions', filter: `couple_id=eq.${coupleId}` }, (p) =>
        callController.handleSessionRow('INSERT', p.new as Row<'call_sessions'>),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'call_sessions', filter: `couple_id=eq.${coupleId}` }, (p) =>
        callController.handleSessionRow('UPDATE', p.new as Row<'call_sessions'>),
      )
      .subscribe()

    // A ring may have started before this tab connected.
    const since = new Date(Date.now() - 45_000).toISOString()
    void fetchRingingCall(coupleId, userId, since)
      .then((row) => {
        if (row) callController.handleSessionRow('INSERT', row)
      })
      .catch(() => undefined)

    const onLeave = () => {
      void callController.hangUp()
    }
    window.addEventListener('pagehide', onLeave)
    return () => {
      window.removeEventListener('pagehide', onLeave)
      detach()
      removeChannel(channel)
      void supabase.removeChannel(sessions)
    }
  }, [active, coupleId, partnerId, userId])

  const call = useCallState()
  const name = partner?.display_name ?? 'Your person'
  const avatar = useAvatarUrl(partner?.avatar_path)
  if (!active) return null

  return (
    <>
      <IncomingCallDialog open={call.phase === 'incoming'} kind={call.kind} name={name} avatar={avatar} />
      {(call.phase === 'outgoing' || call.phase === 'connecting' || call.phase === 'connected' || call.phase === 'reconnecting') && (
        <CallOverlay name={name} avatar={avatar} />
      )}
      {call.phase === 'ended' && <EndedBanner kind={call.kind} name={name} reason={call.endReason} error={call.error} />}
    </>
  )
}

function IncomingCallDialog({ open, kind, name, avatar }: { open: boolean; kind: CallKind; name: string; avatar: string | null }) {
  useEffect(() => {
    if (!open) return
    const ring = startRingtone()
    return () => ring.stop()
  }, [open])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) void callController.declineCall()
      }}
    >
      <DialogContent className="max-w-sm text-center" onInteractOutside={(e) => e.preventDefault()}>
        <div className="flex flex-col items-center gap-3 pt-2">
          <div className="relative">
            <span className="absolute inset-0 animate-ping rounded-full bg-primary/30" aria-hidden="true" />
            <Avatar name={name} src={avatar} size="xl" />
          </div>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>Incoming {kind === 'video' ? 'video' : 'voice'} call…</DialogDescription>
        </div>
        <div className="flex items-center justify-center gap-10 pt-2">
          <RoundButton label="Decline call" tone="danger" onClick={() => void callController.declineCall()}>
            <PhoneOff className="h-6 w-6" />
          </RoundButton>
          <RoundButton label="Accept call" tone="success" onClick={() => void callController.acceptCall()}>
            {kind === 'video' ? <VideoIcon className="h-6 w-6" /> : <Phone className="h-6 w-6" />}
          </RoundButton>
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface RoundButtonProps {
  label: string
  tone: 'danger' | 'success' | 'neutral'
  onClick: () => void
  children: ReactNode
  pressed?: boolean
  disabled?: boolean
}

function RoundButton({ label, tone, onClick, children, pressed, disabled }: RoundButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={cn(
        'flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg outline-none transition focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black/40 active:scale-95 disabled:opacity-40',
        tone === 'danger' && 'bg-red-600 hover:bg-red-500',
        tone === 'success' && 'bg-emerald-600 hover:bg-emerald-500',
        tone === 'neutral' && (pressed ? 'bg-white text-black hover:bg-white/90' : 'bg-white/20 hover:bg-white/30'),
      )}
    >
      {children}
    </button>
  )
}

function useElapsed(connectedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (connectedAt === null) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [connectedAt])
  return connectedAt === null ? 0 : Math.max(0, now - connectedAt)
}

function CallOverlay({ name, avatar }: { name: string; avatar: string | null }) {
  const call = useCallState()
  const remoteRef = useRef<HTMLVideoElement>(null)
  const localRef = useRef<HTMLVideoElement>(null)
  const elapsed = useElapsed(call.connectedAt)

  useEffect(() => {
    const el = remoteRef.current
    if (el && el.srcObject !== call.remoteStream) el.srcObject = call.remoteStream
  }, [call.remoteStream])
  useEffect(() => {
    const el = localRef.current
    if (el && el.srcObject !== call.localStream) el.srcObject = call.localStream
  }, [call.localStream])

  const isVideo = call.kind === 'video'
  const showRemoteVideo = isVideo && call.phase === 'connected' && !call.remoteCameraOff && Boolean(call.remoteStream)
  const label =
    call.phase === 'outgoing'
      ? 'Ringing…'
      : call.phase === 'connecting'
        ? 'Connecting…'
        : call.phase === 'reconnecting'
          ? 'Connection lost — reconnecting…'
          : formatElapsed(elapsed)

  return (
    <div role="dialog" aria-modal="true" aria-label={`${isVideo ? 'Video' : 'Voice'} call with ${name}`} className="fixed inset-0 z-[60] flex flex-col bg-neutral-950 text-white">
      <video
        ref={remoteRef}
        autoPlay
        playsInline
        aria-hidden={!showRemoteVideo}
        className={showRemoteVideo ? 'absolute inset-0 h-full w-full object-cover' : 'pointer-events-none absolute h-px w-px opacity-0'}
      />
      {!showRemoteVideo && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-gradient-to-b from-neutral-900 to-neutral-950 px-6 text-center">
          <Avatar name={name} src={avatar} size="xl" />
          <h2 className="font-display text-2xl font-semibold">{name}</h2>
          {isVideo && call.phase === 'connected' && call.remoteCameraOff && <p className="text-sm text-white/60">Camera is off</p>}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center gap-1 bg-gradient-to-b from-black/60 to-transparent px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))]">
        {showRemoteVideo && <h2 className="font-display text-lg font-semibold drop-shadow">{name}</h2>}
        <p role="status" aria-live="polite" className="text-sm tabular-nums text-white/80 drop-shadow">
          {label}
        </p>
        {call.remoteMuted && call.phase === 'connected' && (
          <p className="flex items-center gap-1 text-xs text-white/70">
            <MicOff className="h-3 w-3" aria-hidden="true" /> {name} is muted
          </p>
        )}
      </div>

      {isVideo && call.localStream && (
        <video
          ref={localRef}
          autoPlay
          playsInline
          muted
          aria-label="Your camera preview"
          className={cn('absolute right-3 top-20 h-36 w-24 -scale-x-100 rounded-xl border border-white/20 bg-black object-cover shadow-xl sm:h-44 sm:w-32', call.cameraOff && 'opacity-30')}
        />
      )}

      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black/70 to-transparent px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-10">
        {!call.turnConfigured && call.phase !== 'connected' && (
          <p className="flex max-w-sm items-start gap-1.5 text-center text-xs text-white/60">
            <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
            No relay (TURN) server is set up, so calls may fail on some strict networks.
          </p>
        )}
        <div className="flex items-center gap-5">
          <RoundButton label={call.muted ? 'Unmute microphone' : 'Mute microphone'} tone="neutral" pressed={call.muted} disabled={!call.localStream} onClick={callController.toggleMute}>
            {call.muted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
          </RoundButton>
          {isVideo && (
            <RoundButton label={call.cameraOff ? 'Turn camera on' : 'Turn camera off'} tone="neutral" pressed={call.cameraOff} disabled={!call.localStream} onClick={callController.toggleCamera}>
              {call.cameraOff ? <VideoOff className="h-6 w-6" /> : <VideoIcon className="h-6 w-6" />}
            </RoundButton>
          )}
          <RoundButton label="Hang up" tone="danger" onClick={() => void callController.hangUp()}>
            <PhoneOff className="h-6 w-6" />
          </RoundButton>
        </div>
      </div>
    </div>
  )
}

function EndedBanner({ kind, name, reason, error }: { kind: CallKind; name: string; reason: EndReason | null; error: string | null }) {
  const hint = reason === 'connection_failed' ? 'If this keeps happening, a relay (TURN) server may be needed on your network.' : null
  return (
    <div role="status" aria-live="polite" className="fixed inset-x-3 top-3 z-[60] mx-auto max-w-sm rounded-2xl border bg-card px-4 py-3 text-center text-sm shadow-xl">
      <p className="font-medium">{endReasonLabel(reason, kind, name)}</p>
      {(error ?? hint) && <p className="mt-1 text-xs text-muted-foreground">{error ?? hint}</p>}
    </div>
  )
}
