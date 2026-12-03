import { z } from 'zod'

const id = z.string().min(1).max(64)
const sdp = z
  .string()
  .min(10)
  .max(30_000)
  .refine((s) => s.startsWith('v=0'), 'not an SDP')

const candidate = z.object({
  candidate: z.string().max(2000),
  sdpMid: z.string().max(64).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(255).nullable().optional(),
  usernameFragment: z.string().max(256).nullable().optional(),
})

export const signalSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('accept'), callId: id, from: id }),
  z.object({ type: z.literal('offer'), callId: id, from: id, sdp }),
  z.object({ type: z.literal('answer'), callId: id, from: id, sdp }),
  z.object({ type: z.literal('ice'), callId: id, from: id, candidate }),
  z.object({ type: z.literal('hangup'), callId: id, from: id }),
  z.object({ type: z.literal('decline'), callId: id, from: id }),
  z.object({ type: z.literal('media'), callId: id, from: id, muted: z.boolean(), cameraOff: z.boolean() }),
])

export type SignalMessage = z.infer<typeof signalSchema>
export type SignalType = SignalMessage['type']

export const SIGNAL_EVENT = 'signal'

/**
 * Validates an untrusted broadcast payload. Returns null unless it is well-formed, sent by the
 * partner, and (when a call is active) addressed to the current call.
 */
export function parseSignal(payload: unknown, ctx: { partnerId: string; callId: string | null }): SignalMessage | null {
  const parsed = signalSchema.safeParse(payload)
  if (!parsed.success) return null
  const msg = parsed.data
  if (msg.from !== ctx.partnerId) return null
  if (ctx.callId && msg.callId !== ctx.callId) return null
  return msg
}
