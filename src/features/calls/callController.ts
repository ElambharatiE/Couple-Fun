import { env } from '@/lib/env'
import { acceptCallSession, createCallSession, endCallSession, postMissedCallMessage } from '@/api/calls'
import { createCallController } from './callCore'
import { buildIceServers, hasTurnServer } from './iceConfig'

const iceServers = buildIceServers({ turnUrl: env.turnUrl, turnUsername: env.turnUsername, turnCredential: env.turnCredential })

/** App-wide call controller (one call at a time). CallHost attaches the realtime transport to it. */
export const callController = createCallController({
  api: {
    createSession: (ctx, kind) => createCallSession(ctx.coupleId, ctx.userId, kind),
    acceptSession: acceptCallSession,
    endSession: endCallSession,
    postMissedCall: (ctx, kind) => postMissedCallMessage(ctx.coupleId, ctx.userId, kind),
  },
  createPeerConnection: (config) => new RTCPeerConnection(config),
  getUserMedia: (constraints) => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return Promise.reject(new DOMException('Media devices unavailable', 'NotSupportedError'))
    }
    return navigator.mediaDevices.getUserMedia(constraints)
  },
  createMediaStream: () => new MediaStream(),
  iceServers,
  hasTurn: hasTurnServer(iceServers),
})

export const startCall = callController.startCall
export const acceptCall = callController.acceptCall
export const declineCall = callController.declineCall
export const hangUp = callController.hangUp
export const toggleMute = callController.toggleMute
export const toggleCamera = callController.toggleCamera

export type { CallSnapshot, CallContext, CallController } from './callCore'
export type { CallKind, CallPhase, EndReason } from './callMachine'
