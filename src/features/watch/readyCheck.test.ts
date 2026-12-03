import { describe, expect, it } from 'vitest'
import {
  canStartCountdown, countdownPhase, GO_DISPLAY_MS, INITIAL_READY_STATE, parseReadyMessage, readyReducer, type ReadyCheckState,
} from './readyCheck'
import { canSendReaction, parseReaction, pushReaction } from './reactions'

describe('ready check', () => {
  it('validates network messages', () => {
    expect(parseReadyMessage({ type: 'ready', ready: true })).toEqual({ type: 'ready', ready: true })
    expect(parseReadyMessage({ type: 'countdown', seconds: 500 })).toEqual({ type: 'countdown', seconds: 30 })
    expect(parseReadyMessage({ type: 'countdown', seconds: 'x' })).toBeNull()
    expect(parseReadyMessage({ type: 'cancel' })).toEqual({ type: 'cancel' })
    expect(parseReadyMessage('go')).toBeNull()
  })

  it('needs both partners ready before a countdown can start', () => {
    let s: ReadyCheckState = readyReducer(INITIAL_READY_STATE, { type: 'local-ready', ready: true })
    expect(canStartCountdown(s)).toBe(false)
    s = readyReducer(s, { type: 'remote', message: { type: 'ready', ready: true }, nowMs: 0 })
    expect(canStartCountdown(s)).toBe(true)
    s = readyReducer(s, { type: 'local-countdown', nowMs: 1000 })
    expect(s).toMatchObject({ endsAtMs: 6000, startedByMe: true })
    expect(canStartCountdown(s)).toBe(false)
  })

  it('anchors a remote countdown to the local clock and cancels when someone un-readies', () => {
    const s = readyReducer({ ...INITIAL_READY_STATE, meReady: true }, { type: 'remote', message: { type: 'countdown', seconds: 5 }, nowMs: 10_000 })
    expect(s).toMatchObject({ endsAtMs: 15_000, startedByMe: false, partnerReady: true })
    expect(readyReducer(s, { type: 'remote', message: { type: 'ready', ready: false }, nowMs: 11_000 }).endsAtMs).toBeNull()
    expect(readyReducer(s, { type: 'local-ready', ready: false }).endsAtMs).toBeNull()
    expect(readyReducer(s, { type: 'remote', message: { type: 'cancel' }, nowMs: 11_000 }).endsAtMs).toBeNull()
  })

  it('walks through the countdown phases', () => {
    const s = { endsAtMs: 10_000 }
    expect(countdownPhase({ endsAtMs: null }, 0)).toEqual({ phase: 'idle' })
    expect(countdownPhase(s, 5_100)).toEqual({ phase: 'counting', secondsLeft: 5 })
    expect(countdownPhase(s, 9_999)).toEqual({ phase: 'counting', secondsLeft: 1 })
    expect(countdownPhase(s, 10_000)).toEqual({ phase: 'go' })
    expect(countdownPhase(s, 10_000 + GO_DISPLAY_MS)).toEqual({ phase: 'done' })
  })
})

describe('reactions', () => {
  it('accepts only whitelisted emoji', () => {
    expect(parseReaction({ emoji: '🔥' })).toBe('🔥')
    expect(parseReaction({ emoji: '<script>' })).toBeNull()
    expect(parseReaction(null)).toBeNull()
  })

  it('caps the on-screen list and rate-limits sending', () => {
    expect(pushReaction([1, 2, 3], 4, 3)).toEqual([2, 3, 4])
    expect(canSendReaction(1000, 1050)).toBe(false)
    expect(canSendReaction(1000, 1200)).toBe(true)
  })
})
