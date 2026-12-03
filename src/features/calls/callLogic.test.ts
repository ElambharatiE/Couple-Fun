import { describe, expect, it } from 'vitest'
import {
  IDLE,
  derivePeerState,
  endReasonLabel,
  formatElapsed,
  fromDbKind,
  isBusy,
  shouldRing,
  toDbKind,
  transition,
  winsGlare,
  type CallEvent,
  type MachineState,
} from './callMachine'
import { DEFAULT_STUN_URL, buildIceServers, hasTurnServer, parseTurnUrls } from './iceConfig'
import { parseSignal } from './signaling'

function run(events: CallEvent[], from: MachineState = IDLE): MachineState {
  return events.reduce(transition, from)
}

describe('call state machine', () => {
  it('runs an outgoing call through ringing, connecting and connected', () => {
    expect(run([{ type: 'START' }]).phase).toBe('outgoing')
    expect(run([{ type: 'START' }, { type: 'REMOTE_ACCEPTED' }]).phase).toBe('connecting')
    expect(run([{ type: 'START' }, { type: 'REMOTE_ACCEPTED' }, { type: 'PEER_CONNECTED' }]).phase).toBe('connected')
  })

  it('does not reach connected without the peer connection reporting it', () => {
    expect(run([{ type: 'INCOMING' }, { type: 'ACCEPT' }]).phase).toBe('connecting')
    expect(run([{ type: 'START' }, { type: 'REMOTE_ACCEPTED' }, { type: 'PEER_DISCONNECTED' }]).phase).toBe('connecting')
  })

  it('ends with the right reason for each outcome', () => {
    expect(run([{ type: 'START' }, { type: 'TIMEOUT' }])).toEqual({ phase: 'ended', endReason: 'no_answer' })
    expect(run([{ type: 'START' }, { type: 'REMOTE_DECLINED' }]).endReason).toBe('remote_declined')
    expect(run([{ type: 'INCOMING' }, { type: 'TIMEOUT' }]).endReason).toBe('missed')
    expect(run([{ type: 'INCOMING' }, { type: 'LOCAL_DECLINE' }]).endReason).toBe('declined')
    expect(run([{ type: 'INCOMING' }, { type: 'ANSWERED_ELSEWHERE' }]).endReason).toBe('answered_elsewhere')
    expect(run([{ type: 'INCOMING' }, { type: 'ACCEPT' }, { type: 'PEER_FAILED' }]).endReason).toBe('connection_failed')
    expect(run([{ type: 'START' }, { type: 'ERROR', reason: 'permission_denied' }]).endReason).toBe('permission_denied')
  })

  it('moves connected calls to reconnecting and back', () => {
    const connected = run([{ type: 'START' }, { type: 'REMOTE_ACCEPTED' }, { type: 'PEER_CONNECTED' }])
    const lost = transition(connected, { type: 'PEER_DISCONNECTED' })
    expect(lost.phase).toBe('reconnecting')
    expect(transition(lost, { type: 'PEER_CONNECTED' }).phase).toBe('connected')
    expect(transition(connected, { type: 'TIMEOUT' }).phase).toBe('connected')
  })

  it('ignores events that make no sense and only starts from idle/ended', () => {
    expect(run([{ type: 'LOCAL_HANGUP' }])).toEqual(IDLE)
    expect(run([{ type: 'START' }, { type: 'START' }]).phase).toBe('outgoing')
    expect(run([{ type: 'START' }, { type: 'INCOMING' }]).phase).toBe('outgoing')
    const ended = run([{ type: 'START' }, { type: 'LOCAL_HANGUP' }])
    expect(ended.phase).toBe('ended')
    expect(transition(ended, { type: 'PEER_CONNECTED' })).toBe(ended)
    expect(transition(ended, { type: 'DISMISS' })).toEqual(IDLE)
    expect(transition(ended, { type: 'START' }).phase).toBe('outgoing')
  })

  it('has small pure helpers that behave', () => {
    expect(isBusy('idle')).toBe(false)
    expect(isBusy('ended')).toBe(false)
    expect(isBusy('connected')).toBe(true)
    expect(toDbKind('voice')).toBe('audio')
    expect(fromDbKind('audio')).toBe('voice')
    expect(fromDbKind('video')).toBe('video')
    expect(winsGlare('a', 'b')).toBe(true)
    expect(winsGlare('b', 'a')).toBe(false)
    expect(formatElapsed(65_000)).toBe('1:05')
    expect(formatElapsed(3_661_000)).toBe('1:01:01')
    expect(endReasonLabel('no_answer', 'voice', 'Sam')).toContain('Sam')
    expect(derivePeerState('connected', 'new')).toBe('connected')
    expect(derivePeerState(undefined, 'completed')).toBe('connected')
    expect(derivePeerState(undefined, 'failed')).toBe('failed')
  })

  it('rings only for fresh partner-initiated ringing calls', () => {
    const now = Date.parse('2025-01-01T10:00:30Z')
    const row = { status: 'ringing', initiated_by: 'them', created_at: '2025-01-01T10:00:20Z' }
    expect(shouldRing(row, 'me', now)).toBe(true)
    expect(shouldRing({ ...row, initiated_by: 'me' }, 'me', now)).toBe(false)
    expect(shouldRing({ ...row, status: 'active' }, 'me', now)).toBe(false)
    expect(shouldRing({ ...row, created_at: '2025-01-01T09:00:00Z' }, 'me', now)).toBe(false)
  })
})

describe('ICE configuration', () => {
  it('defaults to Google STUN only', () => {
    const servers = buildIceServers({})
    expect(servers).toEqual([{ urls: DEFAULT_STUN_URL }])
    expect(hasTurnServer(servers)).toBe(false)
  })

  it('adds TURN only when url, username and credential are all present', () => {
    expect(buildIceServers({ turnUrl: 'turn:t.example.com:3478' })).toHaveLength(1)
    expect(buildIceServers({ turnUrl: 'turn:t.example.com', turnUsername: 'u' })).toHaveLength(1)
    const full = buildIceServers({ turnUrl: 'turn:t.example.com:3478', turnUsername: 'u', turnCredential: 'p' })
    expect(full).toHaveLength(2)
    expect(full[1]).toEqual({ urls: ['turn:t.example.com:3478'], username: 'u', credential: 'p' })
    expect(hasTurnServer(full)).toBe(true)
  })

  it('parses lists and bare hosts', () => {
    expect(parseTurnUrls('turn:a:3478, turns:b:5349 c.example.com')).toEqual(['turn:a:3478', 'turns:b:5349', 'turn:c.example.com'])
    expect(parseTurnUrls('')).toEqual([])
    expect(parseTurnUrls(undefined)).toEqual([])
  })
})

describe('signaling validation', () => {
  const ctx = { partnerId: 'them', callId: 'call-1' }
  const sdp = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\n'

  it('accepts well-formed messages from the partner for the current call', () => {
    expect(parseSignal({ type: 'offer', callId: 'call-1', from: 'them', sdp }, ctx)?.type).toBe('offer')
    expect(parseSignal({ type: 'ice', callId: 'call-1', from: 'them', candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 } }, ctx)?.type).toBe('ice')
    expect(parseSignal({ type: 'media', callId: 'call-1', from: 'them', muted: true, cameraOff: false }, ctx)?.type).toBe('media')
    expect(parseSignal({ type: 'hangup', callId: 'x', from: 'them' }, { partnerId: 'them', callId: null })?.type).toBe('hangup')
  })

  it('rejects malformed, foreign and mismatched messages', () => {
    expect(parseSignal(null, ctx)).toBeNull()
    expect(parseSignal({ type: 'nope', callId: 'call-1', from: 'them' }, ctx)).toBeNull()
    expect(parseSignal({ type: 'offer', callId: 'call-1', from: 'them', sdp: 'not sdp at all' }, ctx)).toBeNull()
    expect(parseSignal({ type: 'offer', callId: 'call-1', from: 'them', sdp: `v=0${'a'.repeat(40_000)}` }, ctx)).toBeNull()
    expect(parseSignal({ type: 'hangup', callId: 'call-1', from: 'stranger' }, ctx)).toBeNull()
    expect(parseSignal({ type: 'hangup', callId: 'other', from: 'them' }, ctx)).toBeNull()
    expect(parseSignal({ type: 'media', callId: 'call-1', from: 'them', muted: 'yes', cameraOff: false }, ctx)).toBeNull()
  })
})
