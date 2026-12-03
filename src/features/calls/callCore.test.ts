import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Row } from '@/types/database'
import { createCallController, type CallApi, type CallContext } from './callCore'
import { RING_TIMEOUT_MS } from './callMachine'
import type { SignalMessage } from './signaling'

const SDP = 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=-\r\n'

class FakeTrack {
  enabled = true
  stopped = false
  constructor(public kind: 'audio' | 'video') {}
  stop() {
    this.stopped = true
  }
}

class FakeStream {
  tracks: FakeTrack[]
  constructor(kinds: ('audio' | 'video')[] = []) {
    this.tracks = kinds.map((k) => new FakeTrack(k))
  }
  getTracks() {
    return this.tracks
  }
  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio')
  }
  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video')
  }
  addTrack(t: FakeTrack) {
    this.tracks.push(t)
  }
}

class FakePC {
  remoteDescription: { type: string; sdp: string } | null = null
  localDescription: { type: string; sdp: string } | null = null
  connectionState = 'new'
  iceConnectionState = 'new'
  closed = false
  candidates: unknown[] = []
  onicecandidate: ((e: { candidate: unknown }) => void) | null = null
  ontrack: ((e: { streams: FakeStream[]; track: FakeTrack }) => void) | null = null
  onconnectionstatechange: (() => void) | null = null
  oniceconnectionstatechange: (() => void) | null = null
  tracks: FakeTrack[] = []
  constructor(public config: RTCConfiguration) {}
  addTrack(t: FakeTrack) {
    this.tracks.push(t)
  }
  createOffer() {
    return Promise.resolve({ type: 'offer', sdp: SDP })
  }
  createAnswer() {
    return Promise.resolve({ type: 'answer', sdp: SDP })
  }
  setLocalDescription(d: { type: string; sdp: string }) {
    this.localDescription = d
    return Promise.resolve()
  }
  setRemoteDescription(d: { type: string; sdp: string }) {
    this.remoteDescription = d
    return Promise.resolve()
  }
  addIceCandidate(c: unknown) {
    this.candidates.push(c)
    return Promise.resolve()
  }
  close() {
    this.closed = true
  }
  setState(state: string) {
    this.connectionState = state
    this.onconnectionstatechange?.()
  }
}

const ME = 'me'
const THEM = 'them'

function setup(over: { getUserMedia?: () => Promise<MediaStream>; acceptWins?: boolean } = {}) {
  const sent: SignalMessage[] = []
  const pcs: FakePC[] = []
  const api: CallApi = {
    createSession: vi.fn(() => Promise.resolve({ id: 'call-1' })),
    acceptSession: vi.fn(() => Promise.resolve(over.acceptWins ?? true)),
    endSession: vi.fn(() => Promise.resolve()),
    postMissedCall: vi.fn(() => Promise.resolve()),
  }
  const streams: FakeStream[] = []
  const controller = createCallController({
    api,
    createPeerConnection: (config) => {
      const pc = new FakePC(config)
      pcs.push(pc)
      return pc as unknown as RTCPeerConnection
    },
    getUserMedia:
      over.getUserMedia ??
      ((c) => {
        const s = new FakeStream(c.video ? ['audio', 'video'] : ['audio'])
        streams.push(s)
        return Promise.resolve(s as unknown as MediaStream)
      }),
    createMediaStream: () => new FakeStream() as unknown as MediaStream,
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    hasTurn: false,
  })
  const ctx: CallContext = { coupleId: 'c', userId: ME, partnerId: THEM, send: (m) => sent.push(m) }
  controller.attach(ctx)
  const signal = (m: Record<string, unknown>) => controller.handleSignal({ callId: 'call-1', from: THEM, ...m })
  return { controller, api, sent, pcs, streams, signal }
}

const ringRow = (over: Partial<Row<'call_sessions'>> = {}): Row<'call_sessions'> => ({
  id: 'call-1',
  couple_id: 'c',
  kind: 'audio',
  initiated_by: THEM,
  status: 'ringing',
  started_at: null,
  ended_at: null,
  created_at: new Date().toISOString(),
  ...over,
})

describe('call controller', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('places a call, negotiates, and only reports connected when the peer connection does', async () => {
    const { controller, api, sent, pcs, signal } = setup()
    await controller.startCall('video')
    expect(api.createSession).toHaveBeenCalledWith(expect.anything(), 'video')
    expect(controller.getSnapshot().phase).toBe('outgoing')
    expect(pcs).toHaveLength(1)
    expect(pcs[0].tracks).toHaveLength(2)

    await signal({ type: 'accept' })
    expect(controller.getSnapshot().phase).toBe('connecting')
    expect(sent.find((m) => m.type === 'offer')).toMatchObject({ callId: 'call-1', from: ME })

    await signal({ type: 'answer', sdp: SDP })
    expect(pcs[0].remoteDescription?.type).toBe('answer')
    expect(controller.getSnapshot().phase).toBe('connecting')
    expect(controller.getSnapshot().connectedAt).toBeNull()

    pcs[0].setState('connected')
    expect(controller.getSnapshot().phase).toBe('connected')
    expect(controller.getSnapshot().connectedAt).not.toBeNull()

    await controller.hangUp()
    expect(sent.at(-1)?.type).toBe('hangup')
    expect(api.endSession).toHaveBeenCalledWith('call-1', 'ended')
    expect(controller.getSnapshot().phase).toBe('ended')
    expect(pcs[0].closed).toBe(true)
  })

  it('buffers ICE candidates until the remote description is set', async () => {
    const { controller, pcs, signal } = setup()
    await controller.startCall('voice')
    await signal({ type: 'accept' })
    await signal({ type: 'ice', candidate: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 } })
    expect(pcs[0].candidates).toHaveLength(0)
    await signal({ type: 'answer', sdp: SDP })
    expect(pcs[0].candidates).toHaveLength(1)
  })

  it('stops with a permission error before ringing the partner', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' })
    const { controller, api } = setup({ getUserMedia: () => Promise.reject(denied) })
    await controller.startCall('voice')
    expect(api.createSession).not.toHaveBeenCalled()
    expect(controller.getSnapshot()).toMatchObject({ phase: 'ended', endReason: 'permission_denied' })
    expect(controller.getSnapshot().error).toMatch(/blocked/)
  })

  it('marks an unanswered call as missed after 45 seconds', async () => {
    const { controller, api, sent, streams } = setup()
    await controller.startCall('voice')
    await vi.advanceTimersByTimeAsync(RING_TIMEOUT_MS - 1)
    expect(controller.getSnapshot().phase).toBe('outgoing')
    await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot()).toMatchObject({ phase: 'ended', endReason: 'no_answer' })
    expect(api.endSession).toHaveBeenCalledWith('call-1', 'missed')
    expect(api.postMissedCall).toHaveBeenCalled()
    expect(sent.at(-1)?.type).toBe('hangup')
    expect(streams[0].tracks.every((t) => t.stopped)).toBe(true)
  })

  it('rings for partner calls, accepts, answers the offer, and ends on remote hangup', async () => {
    const { controller, api, sent, pcs, signal } = setup()
    controller.handleSessionRow('INSERT', ringRow({ kind: 'video' }))
    expect(controller.getSnapshot()).toMatchObject({ phase: 'incoming', kind: 'video', direction: 'incoming' })

    await controller.acceptCall()
    expect(api.acceptSession).toHaveBeenCalledWith('call-1')
    expect(sent[0]).toMatchObject({ type: 'accept', from: ME })
    expect(controller.getSnapshot().phase).toBe('connecting')

    await signal({ type: 'offer', sdp: SDP })
    expect(pcs[0].remoteDescription?.type).toBe('offer')
    expect(sent.some((m) => m.type === 'answer')).toBe(true)
    expect(controller.getSnapshot().phase).toBe('connecting')

    await signal({ type: 'hangup' })
    expect(controller.getSnapshot()).toMatchObject({ phase: 'ended', endReason: 'remote_hangup' })
  })

  it('declines an incoming call', async () => {
    const { controller, api, sent } = setup()
    controller.handleSessionRow('INSERT', ringRow())
    await controller.declineCall()
    expect(sent[0].type).toBe('decline')
    expect(api.endSession).toHaveBeenCalledWith('call-1', 'declined')
    expect(controller.getSnapshot().phase).toBe('idle')
  })

  it('drops an incoming call that another device answered first', async () => {
    const { controller } = setup({ acceptWins: false })
    controller.handleSessionRow('INSERT', ringRow())
    await controller.acceptCall()
    expect(controller.getSnapshot().phase).toBe('idle')
  })

  it('ignores calls it started itself, stale rings, and signals from strangers', async () => {
    const { controller, pcs } = setup()
    controller.handleSessionRow('INSERT', ringRow({ initiated_by: ME }))
    controller.handleSessionRow('INSERT', ringRow({ id: 'old', created_at: new Date(Date.now() - 10 * 60_000).toISOString() }))
    expect(controller.getSnapshot().phase).toBe('idle')

    await controller.startCall('voice')
    await controller.handleSignal({ type: 'hangup', callId: 'call-1', from: 'stranger' })
    await controller.handleSignal({ type: 'hangup', callId: 'other-call', from: THEM })
    await controller.handleSignal('garbage')
    expect(controller.getSnapshot().phase).toBe('outgoing')
    expect(pcs[0].closed).toBe(false)
  })

  it('auto-declines a second incoming call while busy, and resolves glare by lowest id', async () => {
    const { controller, api } = setup()
    await controller.startCall('voice') // own call id: call-1
    controller.handleSessionRow('INSERT', ringRow({ id: 'call-2' }))
    expect(api.endSession).toHaveBeenCalledWith('call-2', 'declined')
    expect(controller.getSnapshot().phase).toBe('outgoing')
  })

  it('toggles mute and camera on the local tracks and tells the partner', async () => {
    const { controller, sent, streams } = setup()
    await controller.startCall('video')
    controller.toggleMute()
    controller.toggleCamera()
    expect(streams[0].getAudioTracks()[0].enabled).toBe(false)
    expect(streams[0].getVideoTracks()[0].enabled).toBe(false)
    expect(controller.getSnapshot()).toMatchObject({ muted: true, cameraOff: true })
    expect(sent.at(-1)).toMatchObject({ type: 'media', muted: true, cameraOff: true })
  })

  it('fails the call when the peer connection fails', async () => {
    const { controller, pcs, signal } = setup()
    await controller.startCall('voice')
    await signal({ type: 'accept' })
    pcs[0].setState('failed')
    expect(controller.getSnapshot()).toMatchObject({ phase: 'ended', endReason: 'connection_failed' })
  })
})
