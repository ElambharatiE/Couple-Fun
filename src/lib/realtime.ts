import type { RealtimeChannel } from '@supabase/supabase-js'
import { getSupabase } from './supabase'

export interface ChannelOptions {
  presenceKey?: string
  /** Receive our own broadcasts (default false). */
  self?: boolean
}

/** Topic names must start with `couple:{coupleId}` so realtime.messages RLS can authorize them. */
export function coupleTopic(coupleId: string, suffix?: string): string {
  return suffix ? `couple:${coupleId}:${suffix}` : `couple:${coupleId}`
}

/**
 * Creates (but does not subscribe) a private, RLS-authorized realtime channel scoped to a couple.
 * Callers attach `.on(...)` handlers and then call `.subscribe()`; clean up with `removeChannel`.
 */
export function createCoupleChannel(coupleId: string, suffix?: string, opts: ChannelOptions = {}): RealtimeChannel {
  return getSupabase().channel(coupleTopic(coupleId, suffix), {
    config: {
      private: true,
      broadcast: { self: opts.self ?? false, ack: false },
      presence: { key: opts.presenceKey ?? '' },
    },
  })
}

export function removeChannel(channel: RealtimeChannel): void {
  void getSupabase().removeChannel(channel)
}
