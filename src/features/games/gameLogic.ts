import type { Json } from '@/types/database'
import { dateInTimezone } from '@/features/points/timezone'

/**
 * Pure state machine for couple games. It mirrors submit_game_answer / complete_game_session in
 * supabase/migrations/..._003_rpc.sql and only ever uses the rows the viewer can actually SEE
 * (game_answers RLS hides the partner's row of a round until the viewer has a row in that round).
 */

export type GameMode = 'predict' | 'both_choose' | 'prompt'
export type AnswerRole = 'answer' | 'guess' | 'choice' | 'judge'

/** Rewarded games per couple per day (game/quiz point transactions); later games award 0 points. */
export const MAX_REWARDED_GAMES_PER_DAY = 3
export const HIGH_COMPATIBILITY = 70
export const MAX_ANSWER_LENGTH = 500

export function toGameMode(mode: string): GameMode | null {
  return mode === 'predict' || mode === 'both_choose' || mode === 'prompt' ? mode : null
}

export function parseOptions(options: Json | null | undefined): string[] | null {
  if (!Array.isArray(options)) return null
  const list = options.filter((o): o is string => typeof o === 'string')
  return list.length >= 2 ? list : null
}

export interface GameAnswer {
  round_index: number
  user_id: string
  role: string
  value: string
  is_correct: boolean | null
}

export interface GameContext {
  mode: GameMode
  createdBy: string
  me: string
  partner: string
  totalRounds: number
}

/** Even rounds belong to the session creator, odd rounds to the other partner. */
export function answererOf(round: number, ctx: Pick<GameContext, 'createdBy' | 'me' | 'partner'>): string {
  const other = ctx.createdBy === ctx.me ? ctx.partner : ctx.me
  return round % 2 === 0 ? ctx.createdBy : other
}

export type RoundPhase =
  | 'answer' // predict: I answer first
  | 'await_guess' // predict: waiting for my partner's guess
  | 'judge' // predict (free text): my partner guessed, I decide if it is right
  | 'guess' // predict: my partner answered (or is about to), I guess
  | 'await_judge' // predict (free text): waiting for my partner to judge my guess
  | 'choose' // both_choose: I have not picked yet
  | 'await_partner' // both_choose: I picked, my partner has not
  | 'perform' // prompt: it is my turn to respond
  | 'partner_turn' // prompt: my partner's turn (their response is private to them)
  | 'done'

export interface RoundState {
  round: number
  answerer: string
  iAmAnswerer: boolean
  phase: RoundPhase
  /** Role I may submit right now, or null while waiting. */
  role: AnswerRole | null
  answer: GameAnswer | null
  guess: GameAnswer | null
  myChoice: GameAnswer | null
  partnerChoice: GameAnswer | null
  /** predict: was the guess right (null until decided). */
  isCorrect: boolean | null
  /** both_choose: did both pick the same option (null until both picked). */
  isMatch: boolean | null
}

function rowFor(answers: GameAnswer[], round: number, role: AnswerRole, userId?: string): GameAnswer | null {
  return answers.find((a) => a.round_index === round && a.role === role && (userId === undefined || a.user_id === userId)) ?? null
}

/**
 * State of one round from the viewer's perspective.
 * `options` is the question's option list (null = free text, which needs a judge in predict games).
 */
export function computeRound(ctx: GameContext, round: number, answers: GameAnswer[], options: string[] | null): RoundState {
  const answerer = answererOf(round, ctx)
  const iAmAnswerer = answerer === ctx.me
  const base: RoundState = {
    round,
    answerer,
    iAmAnswerer,
    phase: 'done',
    role: null,
    answer: null,
    guess: null,
    myChoice: null,
    partnerChoice: null,
    isCorrect: null,
    isMatch: null,
  }

  if (ctx.mode === 'both_choose') {
    const mine = rowFor(answers, round, 'choice', ctx.me)
    const theirs = rowFor(answers, round, 'choice', ctx.partner)
    const state = { ...base, myChoice: mine, partnerChoice: theirs }
    if (!mine) return { ...state, phase: 'choose', role: 'choice' }
    // Reveal rule: the partner's pick only becomes visible (RLS) once I have answered, and counts only when both exist.
    if (!theirs) return { ...state, phase: 'await_partner' }
    return { ...state, phase: 'done', isMatch: mine.value === theirs.value }
  }

  if (ctx.mode === 'prompt') {
    const response = rowFor(answers, round, 'answer', answerer)
    if (!iAmAnswerer) return { ...base, phase: 'partner_turn' }
    if (!response) return { ...base, phase: 'perform', role: 'answer' }
    return { ...base, phase: 'done', answer: response }
  }

  const answer = rowFor(answers, round, 'answer', answerer)
  const guess = rowFor(answers, round, 'guess')
  const withRows = { ...base, answer, guess, isCorrect: guess?.is_correct ?? null }
  if (guess && guess.is_correct !== null) return { ...withRows, phase: 'done' }

  if (iAmAnswerer) {
    if (!answer) return { ...withRows, phase: 'answer', role: 'answer' }
    if (guess && options === null) return { ...withRows, phase: 'judge', role: 'judge' }
    return { ...withRows, phase: 'await_guess' }
  }
  if (!guess) return { ...withRows, phase: 'guess', role: 'guess' }
  return { ...withRows, phase: 'await_judge' }
}

export interface SessionProgress {
  rounds: RoundState[]
  /** Round the viewer should be looking at, or null when nothing is left for them. */
  currentRound: number | null
  completed: number
  total: number
  /** Nothing left for the viewer to do: time to call complete_game_session (idempotent). */
  readyToComplete: boolean
}

export function computeProgress(ctx: GameContext, answers: GameAnswer[], optionsByRound: (string[] | null)[]): SessionProgress {
  const rounds = Array.from({ length: ctx.totalRounds }, (_, i) => computeRound(ctx, i, answers, optionsByRound[i] ?? null))
  // In prompt games my partner's responses are invisible to me, so only my own turns count for me.
  const relevant = ctx.mode === 'prompt' ? rounds.filter((r) => r.iAmAnswerer) : rounds
  const completed = relevant.filter((r) => r.phase === 'done').length
  const current = relevant.find((r) => r.phase !== 'done')
  return {
    rounds,
    currentRound: current?.round ?? null,
    completed,
    total: relevant.length,
    readyToComplete: ctx.totalRounds > 0 && !current,
  }
}

/** Whether the client should call complete_game_session now (only once per session, and only for active sessions). */
export function shouldAttemptCompletion(status: string, progress: SessionProgress, alreadyAttempted: boolean): boolean {
  return status === 'active' && progress.readyToComplete && !alreadyAttempted
}

export type AnswerValidation = { ok: true; value: string } | { ok: false; reason: string }

/** Client-side mirror of the RPC value checks (the server re-validates everything). */
export function validateAnswer(role: AnswerRole, raw: string, options: string[] | null): AnswerValidation {
  const value = raw.trim()
  if (value.length === 0) return { ok: false, reason: 'Please write or choose an answer first.' }
  if (value.length > MAX_ANSWER_LENGTH) return { ok: false, reason: `Keep it under ${MAX_ANSWER_LENGTH} characters.` }
  if (role === 'judge' && value !== 'yes' && value !== 'no') return { ok: false, reason: 'Choose yes or no.' }
  if (options && role !== 'judge' && !options.includes(value)) return { ok: false, reason: 'Pick one of the options.' }
  return { ok: true, value }
}

/** Compatibility percentage shown on the results screen; null when the game has no score (prompt games). */
export function compatibilityPercent(mode: GameMode, totalRounds: number, correctCount: number, matchedCount: number): number | null {
  if (totalRounds <= 0 || mode === 'prompt') return null
  const hits = mode === 'predict' ? correctCount : matchedCount
  return Math.round((Math.min(hits, totalRounds) / totalRounds) * 100)
}

export function compatibilityLabel(percent: number | null): string {
  if (percent === null) return 'Game complete'
  if (percent >= 90) return 'Soulmate sync! 💞'
  if (percent >= HIGH_COMPATIBILITY) return 'Beautifully in tune 💕'
  if (percent >= 40) return 'Still discovering each other ✨'
  return 'Plenty to learn — and that is the fun part 💬'
}

export function isHighCompatibility(percent: number | null): boolean {
  return percent !== null && percent >= HIGH_COMPATIBILITY
}

/** Points the server will award: 10 base + 2 per correct guess (max +10) in predict games; 0 past the daily cap. */
export function pointsPreview(mode: GameMode, correctCount: number, rewardedToday: number): number {
  if (rewardedToday >= MAX_REWARDED_GAMES_PER_DAY) return 0
  return 10 + (mode === 'predict' ? Math.min(correctCount * 2, 10) : 0)
}

export interface TxnLite {
  reason: string
  created_at: string
}

/** Rewarded games already completed "today" in the couple's timezone. */
export function rewardedGamesToday(txns: TxnLite[], timeZone: string, now: Date = new Date()): number {
  const today = dateInTimezone(now, timeZone)
  return txns.filter((t) => (t.reason === 'game' || t.reason === 'quiz') && dateInTimezone(new Date(t.created_at), timeZone) === today).length
}

export function rewardedGamesLeft(rewardedToday: number): number {
  return Math.max(0, MAX_REWARDED_GAMES_PER_DAY - rewardedToday)
}

export const MODE_LABELS: Record<GameMode, string> = {
  predict: 'Answer & guess',
  both_choose: 'Pick together',
  prompt: 'Take turns',
}

export function modeHint(mode: GameMode): string {
  switch (mode) {
    case 'predict':
      return 'One answers, the other guesses. You swap roles every round.'
    case 'both_choose':
      return 'You both pick. Answers are revealed only after you have both chosen.'
    case 'prompt':
      return 'You take turns responding to gentle prompts. Your answers stay on your side — share them out loud!'
  }
}
