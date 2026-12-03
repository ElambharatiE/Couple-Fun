import type { Row } from '@/types/database'
import {
  CONNECT_TIMEOUT_MS,
  IDLE,
  RECONNECT_GRACE_MS,
  RING_TIMEOUT_MS,
  derivePeerState,
  fromDbKind,
  isBusy,
  isLive,
  shouldRing,
  toDbKind,
  transition,
  winsGlare,
  type CallEvent,
  type CallKind,
  type CallPhase,
  type EndReason,
  type MachineState,
  type PeerState,
} from './callMachine'
import { parseSignal, type SignalMessage } from './signaling'

export interface CallSnapshot {
  phase: CallPhase
  callId: string | null
  kind: CallKind
  direction: 'outgoing' | 'incoming' | null
  muted: boolean
  cameraOff: boolean
  remoteMuted: boolean
  remoteCameraOff: boolean
  /** Epoch ms when the peer connection first reported "connected"; null before that. */
  connectedAt: number | null
  localStream: MediaStream | null
  remoteStream: MediaStream | null
  endReason: EndReason | null
  error: string | null
  turnConfigured: boolean
}

export interface CallContext {
  coupleId: string
  userId: string
  partnerId: string
  /** Sends a validated signaling message to the partner (broadcast channel). */
  send: (msg: SignalMessage) => void
}

export interface CallApi {
  createSession: (ctx: CallContext, kind: 'audio' | 'video') => Promise<{ id: string }>
  acceptSession: (id: string) => Promise<boolean>
  endSession: (id: string, status: 'ended' | 'declined' | 'missed') => Promise<void>
  postMissedCall: (ctx: CallContext, kind: 'audio' | 'video') => Promise<void>
}

export interface CallDeps {
  api: CallApi
  createPeerConnection: (config: RTCConfiguration) => RTCPeerConnection
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>
  createMediaStream: () => MediaStream
  iceServers: RTCIceServer[]
  hasTurn: boolean
}

const ENDED_LINGER_MS = 4000

type OutgoingSignal = SignalMessage extends infer T ? (T extends SignalMessage ? Omit<T, 'from' | 'callId'> : never) : never

interface ActiveCall {
  callId: string | null
  kind: CallKind
  direction: 'outgoing' | 'incoming'
  pc: RTCPeerConnection | null
  local: MediaStream | null
  remote: MediaStream | null
  pendingIce: RTCIceCandidateInit[]
  lastOffer: SignalMessage | null
  accepted: boolean
  cancelled: boolean
  timers: Set<ReturnType<typeof setTimeout>>
  connectedOnce: boolean
}

export function describeMediaError(e: unknown): { reason: EndReason; message: string } {
  const name = typeof e === 'object' && e && 'name' in e ? String((e as { name: unknown }).name) : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return { reason: 'permission_denied', message: 'Camera or microphone access was blocked. Allow it in your browser’s site settings and try again.' }
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return { reason: 'error', message: 'No camera or microphone was found on this device.' }
  if (name === 'NotReadableError') return { reason: 'error', message: 'Your camera or microphone is being used by another app.' }
  if (name === 'NotSupportedError' || name === 'TypeError')
    return { reason: 'error', message: 'Calls need a secure (https) connection and a browser with camera and microphone support.' }
  return { reason: 'error', message: 'Could not start the call. Please try again.' }
}

/**
 * Framework-agnostic call controller. Transport (realtime channel) and browser APIs are injected,
 * so the whole lifecycle can be unit-tested with fakes.
 */
export function createCallController(deps: CallDeps) {
  const listeners = new Set<() => void>()
  let ctx: CallContext | null = null
  let call: ActiveCall | null = null
  let machine: MachineState = IDLE
  let lingerTimer: ReturnType<typeof setTimeout> | null = null

  const initial = (): CallSnapshot => ({
    phase: 'idle',
    callId: null,
    kind: 'voice',
    direction: null,
    muted: false,
    cameraOff: false,
    remoteMuted: false,
    remoteCameraOff: false,
    connectedAt: null,
    localStream: null,
    remoteStream: null,
    endReason: null,
    error: null,
    turnConfigured: deps.hasTurn,
  })
  let snapshot: CallSnapshot = initial()

  function publish(patch: Partial<CallSnapshot>) {
    snapshot = { ...snapshot, ...patch }
    listeners.forEach((l) => l())
  }

  function dispatch(event: CallEvent): MachineState {
    machine = transition(machine, event)
    publish({ phase: machine.phase, endReason: machine.endReason })
    return machine
  }

  function later(a: ActiveCall, fn: () => void, ms: number) {
    const t = setTimeout(() => {
      a.timers.delete(t)
      fn()
    }, ms)
    a.timers.add(t)
    return t
  }

  function clearTimers(a: ActiveCall) {
    a.timers.forEach(clearTimeout)
    a.timers.clear()
  }

  function releaseMedia(a: ActiveCall) {
    a.local?.getTracks().forEach((t) => t.stop())
    if (a.pc) {
      a.pc.onicecandidate = null
      a.pc.ontrack = null
      a.pc.onconnectionstatechange = null
      a.pc.oniceconnectionstatechange = null
      try {
        a.pc.close()
      } catch {
        // already closed
      }
    }
  }

  /** Tears the call down and moves to the "ended" summary (auto-dismissed) or straight to idle. */
  function finish(event: CallEvent, opts: { silent?: boolean } = {}) {
    const a = call
    if (a) {
      a.cancelled = true
      clearTimers(a)
      releaseMedia(a)
      call = null
    }
    const next = dispatch(event)
    publish({ localStream: null, remoteStream: null, muted: false, cameraOff: false, remoteMuted: false, remoteCameraOff: false })
    if (lingerTimer) clearTimeout(lingerTimer)
    if (next.phase !== 'ended') return
    if (opts.silent) {
      dispatch({ type: 'DISMISS' })
      publish({ callId: null, direction: null, connectedAt: null })
      return
    }
    lingerTimer = setTimeout(() => {
      lingerTimer = null
      dispatch({ type: 'DISMISS' })
      publish({ callId: null, direction: null, connectedAt: null, error: null })
    }, ENDED_LINGER_MS)
  }

  function resetForNew() {
    if (lingerTimer) clearTimeout(lingerTimer)
    lingerTimer = null
    machine = IDLE
    snapshot = { ...initial(), kind: snapshot.kind }
  }

  function send(msg: OutgoingSignal) {
    if (!ctx || !call?.callId) return
    ctx.send({ ...msg, callId: call.callId, from: ctx.userId } as SignalMessage)
  }

  function setupPeer(a: ActiveCall) {
    const pc = deps.createPeerConnection({ iceServers: deps.iceServers })
    a.pc = pc
    a.local?.getTracks().forEach((t) => pc.addTrack(t, a.local as MediaStream))
    pc.onicecandidate = (e) => {
      if (e.candidate && call === a) send({ type: 'ice', candidate: { ...e.candidate.toJSON(), candidate: e.candidate.candidate } })
    }
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? a.remote ?? deps.createMediaStream()
      if (!e.streams[0]) stream.addTrack(e.track)
      a.remote = stream
      publish({ remoteStream: stream })
    }
    const onState = () => onPeerState(a, derivePeerState(pc.connectionState, pc.iceConnectionState))
    pc.onconnectionstatechange = onState
    pc.oniceconnectionstatechange = onState
  }

  function onPeerState(a: ActiveCall, state: PeerState) {
    if (call !== a) return
    if (state === 'connected') {
      clearTimers(a)
      a.connectedOnce = true
      const wasConnected = machine.phase === 'connected'
      dispatch({ type: 'PEER_CONNECTED' })
      if (!wasConnected && snapshot.connectedAt === null) publish({ connectedAt: Date.now() })
    } else if (state === 'disconnected' && isLive(machine.phase)) {
      dispatch({ type: 'PEER_DISCONNECTED' })
      later(a, () => finish({ type: 'PEER_FAILED' }), RECONNECT_GRACE_MS)
    } else if (state === 'failed' && isLive(machine.phase)) {
      finish({ type: 'PEER_FAILED' })
    }
  }

  async function acquireMedia(kind: CallKind): Promise<MediaStream> {
    return deps.getUserMedia({ audio: true, video: kind === 'video' ? { facingMode: 'user' } : false })
  }

  function failWithMedia(e: unknown) {
    const d = describeMediaError(e)
    publish({ error: d.message })
    finish({ type: 'ERROR', reason: d.reason })
  }

  // Public actions -----------------------------------------------------------------------------

  async function startCall(kind: CallKind): Promise<void> {
    if (!ctx) {
      publish({ error: 'Calls are not available right now.' })
      return
    }
    if (isBusy(machine.phase)) return
    resetForNew()
    const me = ctx
    const a: ActiveCall = {
      callId: null,
      kind,
      direction: 'outgoing',
      pc: null,
      local: null,
      remote: null,
      pendingIce: [],
      lastOffer: null,
      accepted: false,
      cancelled: false,
      timers: new Set(),
      connectedOnce: false,
    }
    call = a
    publish({ kind, direction: 'outgoing', error: null })
    dispatch({ type: 'START' })

    try {
      a.local = await acquireMedia(kind)
    } catch (e) {
      if (call === a) failWithMedia(e)
      return
    }
    if (call !== a || a.cancelled) {
      a.local.getTracks().forEach((t) => t.stop())
      return
    }
    publish({ localStream: a.local })

    try {
      const row = await deps.api.createSession(me, toDbKind(kind))
      a.callId = row.id
    } catch {
      if (call === a) {
        publish({ error: 'Could not start the call. Please try again.' })
        finish({ type: 'ERROR', reason: 'error' })
      }
      return
    }
    if (call !== a || a.cancelled) {
      void deps.api.endSession(a.callId, 'missed').catch(() => undefined)
      return
    }
    publish({ callId: a.callId })
    setupPeer(a)
    later(a, () => void giveUpRinging(a), RING_TIMEOUT_MS)
  }

  async function giveUpRinging(a: ActiveCall) {
    if (call !== a || machine.phase !== 'outgoing' || !a.callId || !ctx) return
    const id = a.callId
    const me = ctx
    send({ type: 'hangup' })
    finish({ type: 'TIMEOUT' })
    await deps.api.endSession(id, 'missed').catch(() => undefined)
    await deps.api.postMissedCall(me, toDbKind(a.kind)).catch(() => undefined)
  }

  async function acceptCall(): Promise<void> {
    const a = call
    if (!a || a.direction !== 'incoming' || machine.phase !== 'incoming' || !a.callId || a.accepted) return
    a.accepted = true
    clearTimers(a)
    const id = a.callId
    try {
      a.local = await acquireMedia(a.kind)
    } catch (e) {
      if (call !== a) return
      send({ type: 'decline' })
      void deps.api.endSession(id, 'declined').catch(() => undefined)
      failWithMedia(e)
      return
    }
    if (call !== a || a.cancelled) {
      a.local.getTracks().forEach((t) => t.stop())
      return
    }
    let won: boolean
    try {
      won = await deps.api.acceptSession(id)
    } catch {
      won = false
    }
    if (call !== a || a.cancelled) {
      a.local.getTracks().forEach((t) => t.stop())
      return
    }
    if (!won) {
      finish({ type: 'ANSWERED_ELSEWHERE' }, { silent: true })
      return
    }
    publish({ localStream: a.local })
    dispatch({ type: 'ACCEPT' })
    setupPeer(a)
    later(a, () => finish({ type: 'TIMEOUT' }), CONNECT_TIMEOUT_MS)
    // The caller creates the offer once it hears "accept". Repeat the signal in case the first was missed.
    send({ type: 'accept' })
    let attempts = 0
    const repeat = () => {
      if (call !== a || a.pc?.remoteDescription || attempts >= 5) return
      attempts++
      send({ type: 'accept' })
      later(a, repeat, 3000)
    }
    later(a, repeat, 3000)
  }

  async function declineCall(): Promise<void> {
    const a = call
    if (!a || a.direction !== 'incoming' || machine.phase !== 'incoming') return
    const id = a.callId
    send({ type: 'decline' })
    finish({ type: 'LOCAL_DECLINE' }, { silent: true })
    if (id) await deps.api.endSession(id, 'declined').catch(() => undefined)
  }

  async function hangUp(): Promise<void> {
    const a = call
    if (!a) {
      if (machine.phase === 'ended') {
        if (lingerTimer) clearTimeout(lingerTimer)
        lingerTimer = null
        dispatch({ type: 'DISMISS' })
        publish({ callId: null, direction: null, connectedAt: null, error: null })
      }
      return
    }
    if (a.direction === 'incoming' && machine.phase === 'incoming') return declineCall()
    const id = a.callId
    const wasRinging = machine.phase === 'outgoing'
    const kind = a.kind
    send({ type: 'hangup' })
    a.cancelled = true
    finish({ type: 'LOCAL_HANGUP' })
    if (id) {
      await deps.api.endSession(id, wasRinging ? 'missed' : 'ended').catch(() => undefined)
      if (wasRinging && ctx) await deps.api.postMissedCall(ctx, toDbKind(kind)).catch(() => undefined)
    }
  }

  function toggleMute(): void {
    const a = call
    if (!a?.local) return
    const muted = !snapshot.muted
    a.local.getAudioTracks().forEach((t) => (t.enabled = !muted))
    publish({ muted })
    send({ type: 'media', muted, cameraOff: snapshot.cameraOff })
  }

  function toggleCamera(): void {
    const a = call
    if (!a?.local || a.kind !== 'video') return
    const tracks = a.local.getVideoTracks()
    if (tracks.length === 0) return
    const cameraOff = !snapshot.cameraOff
    tracks.forEach((t) => (t.enabled = !cameraOff))
    publish({ cameraOff })
    send({ type: 'media', muted: snapshot.muted, cameraOff })
  }

  // Incoming events ----------------------------------------------------------------------------

  async function flushIce(a: ActiveCall) {
    const pending = a.pendingIce.splice(0)
    for (const c of pending) await a.pc?.addIceCandidate(c).catch(() => undefined)
  }

  async function handleSignal(payload: unknown): Promise<void> {
    const a = call
    if (!ctx || !a || !a.callId) return
    const msg = parseSignal(payload, { partnerId: ctx.partnerId, callId: a.callId })
    if (!msg) return
    switch (msg.type) {
      case 'accept': {
        if (a.direction !== 'outgoing' || !a.pc) return
        if (a.lastOffer) {
          ctx.send(a.lastOffer)
          return
        }
        if (machine.phase !== 'outgoing') return
        clearTimers(a)
        dispatch({ type: 'REMOTE_ACCEPTED' })
        later(a, () => finish({ type: 'TIMEOUT' }), CONNECT_TIMEOUT_MS)
        try {
          const offer = await a.pc.createOffer()
          await a.pc.setLocalDescription(offer)
          if (call !== a || !offer.sdp) return
          a.lastOffer = { type: 'offer', callId: a.callId, from: ctx.userId, sdp: offer.sdp }
          ctx.send(a.lastOffer)
        } catch {
          if (call === a) finish({ type: 'ERROR', reason: 'error' })
        }
        return
      }
      case 'offer': {
        if (a.direction !== 'incoming' || !a.pc || a.pc.remoteDescription) return
        try {
          await a.pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp })
          await flushIce(a)
          const answer = await a.pc.createAnswer()
          await a.pc.setLocalDescription(answer)
          if (call === a && answer.sdp) send({ type: 'answer', sdp: answer.sdp })
        } catch {
          if (call === a) finish({ type: 'ERROR', reason: 'error' })
        }
        return
      }
      case 'answer': {
        if (a.direction !== 'outgoing' || !a.pc || a.pc.remoteDescription) return
        try {
          await a.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp })
          await flushIce(a)
        } catch {
          if (call === a) finish({ type: 'ERROR', reason: 'error' })
        }
        return
      }
      case 'ice': {
        if (!a.pc) return
        if (a.pc.remoteDescription) await a.pc.addIceCandidate(msg.candidate).catch(() => undefined)
        else a.pendingIce.push(msg.candidate)
        return
      }
      case 'media':
        publish({ remoteMuted: msg.muted, remoteCameraOff: msg.cameraOff })
        return
      case 'decline':
        if (machine.phase === 'outgoing') {
          finish({ type: 'REMOTE_DECLINED' })
          void deps.api.endSession(a.callId, 'declined').catch(() => undefined)
        }
        return
      case 'hangup':
        finish({ type: 'REMOTE_HANGUP' })
        return
    }
  }

  /** Feeds postgres_changes events for call_sessions (INSERT = new ring, UPDATE = lifecycle changes). */
  function handleSessionRow(type: 'INSERT' | 'UPDATE', row: Row<'call_sessions'>): void {
    if (!ctx) return
    const me = ctx
    if (type === 'INSERT' || row.status === 'ringing') {
      if (row.initiated_by !== me.partnerId || !shouldRing(row, me.userId, Date.now())) return
      if (call?.callId === row.id) return
      if (isBusy(machine.phase)) {
        const own = call
        if (own?.direction === 'outgoing' && own.callId && machine.phase === 'outgoing') {
          if (winsGlare(own.callId, row.id)) {
            void deps.api.endSession(row.id, 'declined').catch(() => undefined)
            return
          }
          // The partner's call wins: drop ours silently and ring.
          void deps.api.endSession(own.callId, 'declined').catch(() => undefined)
          finish({ type: 'LOCAL_HANGUP' }, { silent: true })
        } else {
          void deps.api.endSession(row.id, 'declined').catch(() => undefined)
          return
        }
      }
      resetForNew()
      const a: ActiveCall = {
        callId: row.id,
        kind: fromDbKind(row.kind),
        direction: 'incoming',
        pc: null,
        local: null,
        remote: null,
        pendingIce: [],
        lastOffer: null,
        accepted: false,
        cancelled: false,
        timers: new Set(),
        connectedOnce: false,
      }
      call = a
      publish({ callId: row.id, kind: a.kind, direction: 'incoming', error: null })
      dispatch({ type: 'INCOMING' })
      later(a, () => finish({ type: 'TIMEOUT' }), RING_TIMEOUT_MS)
      return
    }

    const a = call
    if (!a || a.callId !== row.id) return
    if (row.status === 'ended') finish({ type: 'REMOTE_HANGUP' })
    else if (row.status === 'declined') {
      if (a.direction === 'outgoing') finish({ type: 'REMOTE_DECLINED' })
      else if (!a.accepted) finish({ type: 'ANSWERED_ELSEWHERE' }, { silent: true })
    } else if (row.status === 'missed') {
      if (a.direction === 'incoming') finish({ type: 'REMOTE_HANGUP' })
    } else if (row.status === 'active' && a.direction === 'incoming' && !a.accepted && machine.phase === 'incoming') {
      finish({ type: 'ANSWERED_ELSEWHERE' }, { silent: true })
    }
  }

  function attach(context: CallContext): () => void {
    ctx = context
    return () => {
      if (ctx === context) {
        if (call) void hangUp()
        ctx = null
      }
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: (): CallSnapshot => snapshot,
    attach,
    startCall,
    acceptCall,
    declineCall,
    hangUp,
    toggleMute,
    toggleCamera,
    handleSignal,
    handleSessionRow,
  }
}

export type CallController = ReturnType<typeof createCallController>
