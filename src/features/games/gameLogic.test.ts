import { describe, expect, it } from 'vitest'
import {
  answererOf,
  compatibilityPercent,
  computeProgress,
  computeRound,
  parseOptions,
  pointsPreview,
  rewardedGamesToday,
  shouldAttemptCompletion,
  validateAnswer,
  type GameAnswer,
  type GameContext,
} from './gameLogic'

const A = 'user-a' // session creator
const B = 'user-b'

const ctxFor = (mode: GameContext['mode'], me: string, totalRounds = 3): GameContext => ({
  mode,
  createdBy: A,
  me,
  partner: me === A ? B : A,
  totalRounds,
})

const row = (round: number, user: string, role: string, value: string, is_correct: boolean | null = null): GameAnswer => ({
  round_index: round,
  user_id: user,
  role,
  value,
  is_correct,
})

describe('turn ownership', () => {
  it('alternates the answerer: creator on even rounds, partner on odd rounds', () => {
    const ctx = ctxFor('predict', A)
    expect([0, 1, 2, 3].map((r) => answererOf(r, ctx))).toEqual([A, B, A, B])
    // Same assignment from the other partner's point of view.
    const ctxB = ctxFor('predict', B)
    expect([0, 1, 2, 3].map((r) => answererOf(r, ctxB))).toEqual([A, B, A, B])
  })
})

describe('predict mode with options (auto-correct)', () => {
  const opts = ['x', 'y']
  it('walks the answerer and the guesser through a round', () => {
    expect(computeRound(ctxFor('predict', A), 0, [], opts)).toMatchObject({ phase: 'answer', role: 'answer' })
    expect(computeRound(ctxFor('predict', B), 0, [], opts)).toMatchObject({ phase: 'guess', role: 'guess' })

    const answered = [row(0, A, 'answer', 'x')]
    expect(computeRound(ctxFor('predict', A), 0, answered, opts)).toMatchObject({ phase: 'await_guess', role: null })

    const guessed = [...answered, row(0, B, 'guess', 'x', true)]
    expect(computeRound(ctxFor('predict', A), 0, guessed, opts)).toMatchObject({ phase: 'done', isCorrect: true })
    expect(computeRound(ctxFor('predict', B), 0, guessed, opts)).toMatchObject({ phase: 'done', isCorrect: true })
  })

  it('never asks the answerer to judge when options auto-score the guess', () => {
    const rows = [row(0, A, 'answer', 'x'), row(0, B, 'guess', 'y', false)]
    const a = computeRound(ctxFor('predict', A), 0, rows, opts)
    expect(a.phase).toBe('done')
    expect(a.isCorrect).toBe(false)
  })

  it('swaps roles on odd rounds', () => {
    expect(computeRound(ctxFor('predict', B), 1, [], opts)).toMatchObject({ phase: 'answer', role: 'answer' })
    expect(computeRound(ctxFor('predict', A), 1, [], opts)).toMatchObject({ phase: 'guess', role: 'guess' })
  })
})

describe('predict mode with free text (needs a judge)', () => {
  const rows = [row(0, A, 'answer', 'pasta'), row(0, B, 'guess', 'pizza')]
  it('waits for the answerer to judge, then closes the round', () => {
    expect(computeRound(ctxFor('predict', A), 0, rows, null)).toMatchObject({ phase: 'judge', role: 'judge' })
    expect(computeRound(ctxFor('predict', B), 0, rows, null)).toMatchObject({ phase: 'await_judge', role: null })
    const judged = [row(0, A, 'answer', 'pasta'), row(0, B, 'guess', 'pizza', false), row(0, A, 'judge', 'no')]
    expect(computeRound(ctxFor('predict', A), 0, judged, null)).toMatchObject({ phase: 'done', isCorrect: false })
    expect(computeRound(ctxFor('predict', B), 0, judged, null)).toMatchObject({ phase: 'done', isCorrect: false })
  })

  it('reveal rule: the guesser sees no answer row until they have guessed', () => {
    // RLS hides A's answer from B, so B only holds their own rows.
    const stateBeforeGuess = computeRound(ctxFor('predict', B), 0, [], null)
    expect(stateBeforeGuess.answer).toBeNull()
    expect(stateBeforeGuess.phase).toBe('guess')
    const stateAfterGuess = computeRound(ctxFor('predict', B), 0, rows, null)
    expect(stateAfterGuess.answer?.value).toBe('pasta')
  })
})

describe('both_choose mode', () => {
  it('reveals only after both answered', () => {
    const mine = [row(0, A, 'choice', 'Beach')]
    const waiting = computeRound(ctxFor('both_choose', A), 0, mine, ['Beach', 'Mountains'])
    expect(waiting).toMatchObject({ phase: 'await_partner', role: null, isMatch: null })
    expect(waiting.partnerChoice).toBeNull()

    const both = [...mine, row(0, B, 'choice', 'Beach')]
    expect(computeRound(ctxFor('both_choose', A), 0, both, ['Beach', 'Mountains'])).toMatchObject({ phase: 'done', isMatch: true })
    const differ = [...mine, row(0, B, 'choice', 'Mountains')]
    expect(computeRound(ctxFor('both_choose', B), 0, differ, null)).toMatchObject({ phase: 'done', isMatch: false })
  })

  it('lets both partners pick in any order (no turn ownership)', () => {
    expect(computeRound(ctxFor('both_choose', A), 1, [], null).role).toBe('choice')
    expect(computeRound(ctxFor('both_choose', B), 1, [], null).role).toBe('choice')
  })
})

describe('prompt mode', () => {
  it('only the answerer acts; the partner turn is informational', () => {
    expect(computeRound(ctxFor('prompt', A), 0, [], null)).toMatchObject({ phase: 'perform', role: 'answer' })
    expect(computeRound(ctxFor('prompt', B), 0, [], null)).toMatchObject({ phase: 'partner_turn', role: null })
    expect(computeRound(ctxFor('prompt', B), 1, [], null)).toMatchObject({ phase: 'perform', role: 'answer' })
  })
})

describe('session progress and completion', () => {
  it('predict: stays on the first unfinished round and completes when all guesses are scored', () => {
    const ctx = ctxFor('predict', A, 2)
    const opts = [['x', 'y'], ['x', 'y']]
    let progress = computeProgress(ctx, [row(0, A, 'answer', 'x'), row(0, B, 'guess', 'x', true)], opts)
    expect(progress).toMatchObject({ currentRound: 1, completed: 1, total: 2, readyToComplete: false })

    const all = [
      row(0, A, 'answer', 'x'),
      row(0, B, 'guess', 'x', true),
      row(1, B, 'answer', 'y'),
      row(1, A, 'guess', 'x', false),
    ]
    progress = computeProgress(ctx, all, opts)
    expect(progress).toMatchObject({ currentRound: null, completed: 2, readyToComplete: true })
  })

  it('both_choose: not ready until both picked every round', () => {
    const ctx = ctxFor('both_choose', A, 2)
    const rows = [row(0, A, 'choice', 'x'), row(0, B, 'choice', 'x'), row(1, A, 'choice', 'y')]
    expect(computeProgress(ctx, rows, [null, null]).readyToComplete).toBe(false)
    const full = [...rows, row(1, B, 'choice', 'x')]
    expect(computeProgress(ctx, full, [null, null])).toMatchObject({ readyToComplete: true, completed: 2 })
  })

  it('prompt: counts only my own turns because my partner answers are hidden', () => {
    const ctx = ctxFor('prompt', B, 4)
    expect(computeProgress(ctx, [], [null, null, null, null])).toMatchObject({ currentRound: 1, completed: 0, total: 2 })
    const done = [row(1, B, 'answer', 'did it'), row(3, B, 'answer', 'did it too')]
    expect(computeProgress(ctx, done, [null, null, null, null])).toMatchObject({ currentRound: null, completed: 2, readyToComplete: true })
  })

  it('attempts completion exactly once, only for active sessions', () => {
    const ready = computeProgress(ctxFor('both_choose', A, 1), [row(0, A, 'choice', 'x'), row(0, B, 'choice', 'x')], [null])
    expect(shouldAttemptCompletion('active', ready, false)).toBe(true)
    expect(shouldAttemptCompletion('active', ready, true)).toBe(false)
    expect(shouldAttemptCompletion('completed', ready, false)).toBe(false)
    const notReady = computeProgress(ctxFor('both_choose', A, 1), [], [null])
    expect(shouldAttemptCompletion('active', notReady, false)).toBe(false)
  })
})

describe('scoring helpers', () => {
  it('computes compatibility per mode', () => {
    expect(compatibilityPercent('predict', 8, 6, 0)).toBe(75)
    expect(compatibilityPercent('both_choose', 10, 0, 7)).toBe(70)
    expect(compatibilityPercent('prompt', 8, 0, 0)).toBeNull()
    expect(compatibilityPercent('predict', 0, 0, 0)).toBeNull()
  })

  it('previews server points including the daily cap', () => {
    expect(pointsPreview('predict', 8, 0)).toBe(20)
    expect(pointsPreview('predict', 2, 1)).toBe(14)
    expect(pointsPreview('both_choose', 0, 2)).toBe(10)
    expect(pointsPreview('both_choose', 0, 3)).toBe(0)
  })

  it('counts rewarded games on the couple calendar day', () => {
    const now = new Date('2026-03-10T20:00:00Z')
    const txns = [
      { reason: 'game', created_at: '2026-03-10T01:00:00Z' },
      { reason: 'quiz', created_at: '2026-03-10T19:00:00Z' },
      { reason: 'memory', created_at: '2026-03-10T19:00:00Z' },
      { reason: 'game', created_at: '2026-03-09T10:00:00Z' },
    ]
    expect(rewardedGamesToday(txns, 'UTC', now)).toBe(2)
    // In Tokyo it is already the 11th, so only the 19:00Z quiz (04:00 on the 11th there) is "today".
    expect(rewardedGamesToday(txns, 'Asia/Tokyo', now)).toBe(1)
  })
})

describe('input validation', () => {
  it('rejects empty, over-long and non-option answers', () => {
    expect(validateAnswer('answer', '   ', null).ok).toBe(false)
    expect(validateAnswer('answer', 'x'.repeat(501), null).ok).toBe(false)
    expect(validateAnswer('guess', 'z', ['x', 'y']).ok).toBe(false)
    expect(validateAnswer('guess', ' x ', ['x', 'y'])).toEqual({ ok: true, value: 'x' })
    expect(validateAnswer('judge', 'maybe', null).ok).toBe(false)
    expect(validateAnswer('judge', 'yes', null).ok).toBe(true)
  })

  it('parses option arrays defensively', () => {
    expect(parseOptions(['a', 'b'])).toEqual(['a', 'b'])
    expect(parseOptions(null)).toBeNull()
    expect(parseOptions({ a: 1 })).toBeNull()
    expect(parseOptions(['only'])).toBeNull()
  })
})
