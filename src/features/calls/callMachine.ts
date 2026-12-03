import type { Row } from '@/types/database'

export type CallKind = 'voice' | 'video'
export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'connected' | 'reconnecting' | 'ended'

export type EndReason =
  | 'hangup'
  | 'remote_hangup'
  | 'declined'
  | 'remote_declined'
  | 'no_answer'
  | 'missed'
  | 'connection_failed'
  | 'permission_denied'
  | 'answered_elsewhere'
  | 'error'

export type CallEvent =
  | { type: 'START' }
  | { type: 'INCOMING' }
  | { type: 'ACCEPT' }
  | { type: 'REMOTE_ACCEPTED' }
  | { type: 'PEER_CONNECTED' }
  | { type: 'PEER_DISCONNECTED' }
  | { type: 'PEER_FAILED' }
  | { type: 'LOCAL_HANGUP' }
  | { type: 'LOCAL_DECLINE' }
  | { type: 'REMOTE_HANGUP' }
  | { type: 'REMOTE_DECLINED' }
  | { type: 'ANSWERED_ELSEWHERE' }
  | { type: 'TIMEOUT' }
  | { type: 'ERROR'; reason?: EndReason }
  | { type: 'DISMISS' }

export interface MachineState {
  phase: CallPhase
  endReason: EndReason | null
}

export const IDLE: MachineState = { phase: 'idle', endReason: null }

const ended = (endReason: EndReason): MachineState => ({ phase: 'ended', endReason })
const live: CallPhase[] = ['connecting', 'connected', 'reconnecting']

/** Pure call lifecycle reducer. Events that make no sense in the current phase are ignored. */
export function transition(state: MachineState, event: CallEvent): MachineState {
  const { phase } = state
  if (event.type === 'START') return phase === 'idle' || phase === 'ended' ? { phase: 'outgoing', endReason: null } : state
  if (event.type === 'INCOMING') return phase === 'idle' || phase === 'ended' ? { phase: 'incoming', endReason: null } : state
  if (event.type === 'DISMISS') return phase === 'ended' ? IDLE : state
  if (phase === 'idle' || phase === 'ended') return state

  if (event.type === 'ERROR') return ended(event.reason ?? 'error')

  switch (phase) {
    case 'outgoing':
      switch (event.type) {
        case 'REMOTE_ACCEPTED':
          return { phase: 'connecting', endReason: null }
        case 'REMOTE_DECLINED':
          return ended('remote_declined')
        case 'TIMEOUT':
          return ended('no_answer')
        case 'LOCAL_HANGUP':
          return ended('hangup')
        case 'REMOTE_HANGUP':
          return ended('remote_hangup')
        default:
          return state
      }
    case 'incoming':
      switch (event.type) {
        case 'ACCEPT':
          return { phase: 'connecting', endReason: null }
        case 'LOCAL_DECLINE':
        case 'LOCAL_HANGUP':
          return ended('declined')
        case 'TIMEOUT':
        case 'REMOTE_HANGUP':
          return ended('missed')
        case 'ANSWERED_ELSEWHERE':
          return ended('answered_elsewhere')
        default:
          return state
      }
    default:
      // connecting | connected | reconnecting
      switch (event.type) {
        case 'PEER_CONNECTED':
          return { phase: 'connected', endReason: null }
        case 'PEER_DISCONNECTED':
          return phase === 'connected' ? { phase: 'reconnecting', endReason: null } : state
        case 'PEER_FAILED':
          return ended('connection_failed')
        case 'TIMEOUT':
          return phase === 'connected' ? state : ended('connection_failed')
        case 'LOCAL_HANGUP':
          return ended('hangup')
        case 'REMOTE_HANGUP':
          return ended('remote_hangup')
        default:
          return state
      }
  }
}

export const isLive = (phase: CallPhase): boolean => live.includes(phase)
/** True while a call occupies the UI/devices (not idle and not just showing the "ended" summary). */
export const isBusy = (phase: CallPhase): boolean => phase !== 'idle' && phase !== 'ended'

export type PeerState = 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed'

/** Combines `connectionState` with the older `iceConnectionState` for browsers that lack the former. */
export function derivePeerState(connectionState: string | undefined, iceState: string | undefined): PeerState {
  const known: PeerState[] = ['new', 'connecting', 'connected', 'disconnected', 'failed', 'closed']
  if (connectionState && (known as string[]).includes(connectionState)) return connectionState as PeerState
  switch (iceState) {
    case 'checking':
      return 'connecting'
    case 'connected':
    case 'completed':
      return 'connected'
    case 'disconnected':
      return 'disconnected'
    case 'failed':
      return 'failed'
    case 'closed':
      return 'closed'
    default:
      return 'new'
  }
}

export const toDbKind = (kind: CallKind): 'audio' | 'video' => (kind === 'voice' ? 'audio' : 'video')
export const fromDbKind = (kind: string): CallKind => (kind === 'video' ? 'video' : 'voice')

export const RING_TIMEOUT_MS = 45_000
export const CONNECT_TIMEOUT_MS = 30_000
export const RECONNECT_GRACE_MS = 15_000
const STALE_RING_MS = 60_000

/** Should this call_sessions row ring on my device? (partner-initiated, still ringing, fresh) */
export function shouldRing(row: Pick<Row<'call_sessions'>, 'status' | 'initiated_by' | 'created_at'>, meId: string, now: number): boolean {
  if (row.status !== 'ringing' || row.initiated_by === meId) return false
  const created = Date.parse(row.created_at)
  return Number.isFinite(created) && now - created <= STALE_RING_MS
}

/** Glare: both sides started a call at once. The call with the smaller id wins on both devices. */
export function winsGlare(ownCallId: string, incomingCallId: string): boolean {
  return ownCallId < incomingCallId
}

export function endReasonLabel(reason: EndReason | null, kind: CallKind, partnerName: string): string {
  const what = kind === 'video' ? 'video call' : 'voice call'
  switch (reason) {
    case 'hangup':
    case 'remote_hangup':
      return 'Call ended'
    case 'declined':
      return 'Call declined'
    case 'remote_declined':
      return `${partnerName} declined the call`
    case 'no_answer':
      return `${partnerName} didn't answer`
    case 'missed':
      return `Missed ${what} from ${partnerName}`
    case 'connection_failed':
      return "Couldn't connect the call"
    case 'permission_denied':
      return 'Camera or microphone blocked'
    case 'answered_elsewhere':
      return 'Answered on another device'
    default:
      return 'Call failed'
  }
}

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}
