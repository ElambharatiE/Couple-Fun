export const READY_EVENT = 'ready-check'
export const COUNTDOWN_SECONDS = 5
/** How long "Press play now!" stays on screen after the countdown hits zero. */
export const GO_DISPLAY_MS = 4000

export type ReadyMessage = { type: 'ready'; ready: boolean } | { type: 'countdown'; seconds: number } | { type: 'cancel' }

export interface ReadyCheckState {
  meReady: boolean
  partnerReady: boolean
  /** Local clock time at which the countdown reaches zero (derived from a relative duration, so clock skew is irrelevant). */
  endsAtMs: number | null
  startedByMe: boolean
}

export const INITIAL_READY_STATE: ReadyCheckState = { meReady: false, partnerReady: false, endsAtMs: null, startedByMe: false }

export type ReadyAction =
  | { type: 'local-ready'; ready: boolean }
  | { type: 'local-countdown'; nowMs: number; seconds?: number }
  | { type: 'local-cancel' }
  | { type: 'remote'; message: ReadyMessage; nowMs: number }
  | { type: 'reset' }

export function parseReadyMessage(payload: unknown): ReadyMessage | null {
  if (typeof payload !== 'object' || payload === null) return null
  const p = payload as { type?: unknown; ready?: unknown; seconds?: unknown }
  if (p.type === 'ready' && typeof p.ready === 'boolean') return { type: 'ready', ready: p.ready }
  if (p.type === 'countdown' && typeof p.seconds === 'number' && Number.isFinite(p.seconds)) {
    return { type: 'countdown', seconds: Math.min(30, Math.max(1, Math.round(p.seconds))) }
  }
  if (p.type === 'cancel') return { type: 'cancel' }
  return null
}

export function readyReducer(state: ReadyCheckState, action: ReadyAction): ReadyCheckState {
  switch (action.type) {
    case 'local-ready':
      return { ...state, meReady: action.ready, endsAtMs: action.ready ? state.endsAtMs : null }
    case 'local-countdown':
      return { ...state, endsAtMs: action.nowMs + (action.seconds ?? COUNTDOWN_SECONDS) * 1000, startedByMe: true }
    case 'local-cancel':
      return { ...state, endsAtMs: null, startedByMe: false }
    case 'remote': {
      const m = action.message
      if (m.type === 'ready') return { ...state, partnerReady: m.ready, endsAtMs: m.ready ? state.endsAtMs : null }
      if (m.type === 'countdown') return { ...state, endsAtMs: action.nowMs + m.seconds * 1000, startedByMe: false, partnerReady: true }
      return { ...state, endsAtMs: null, startedByMe: false }
    }
    case 'reset':
      return INITIAL_READY_STATE
  }
}

export function canStartCountdown(state: ReadyCheckState): boolean {
  return state.meReady && state.partnerReady && state.endsAtMs === null
}

export type CountdownPhase = { phase: 'idle' } | { phase: 'counting'; secondsLeft: number } | { phase: 'go' } | { phase: 'done' }

export function countdownPhase(state: Pick<ReadyCheckState, 'endsAtMs'>, nowMs: number): CountdownPhase {
  if (state.endsAtMs === null) return { phase: 'idle' }
  const remaining = state.endsAtMs - nowMs
  if (remaining > 0) return { phase: 'counting', secondsLeft: Math.ceil(remaining / 1000) }
  return remaining > -GO_DISPLAY_MS ? { phase: 'go' } : { phase: 'done' }
}
