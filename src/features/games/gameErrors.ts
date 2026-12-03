import { errorMessage } from '@/lib/utils'

const GAME_ERRORS: Record<string, string> = {
  not_your_turn: "It's not your turn for this step yet.",
  answer_not_ready: 'Your partner has not answered this round yet. We will let you know as soon as they do.',
  guess_not_ready: 'Your partner has not guessed yet.',
  already_submitted: 'You already answered this round.',
  session_not_active: 'This game has already finished.',
  game_not_finished: 'The game is not finished yet — your partner still has a few turns to go.',
  invalid_option: 'Please pick one of the options.',
  invalid_answer: 'That answer is not valid. Try something between 1 and 500 characters.',
  game_not_found: 'We could not find that game.',
  no_questions: 'This game has no questions yet.',
  session_not_found: 'We could not find that game session.',
  rate_limited: 'You are starting games very quickly — take a breath and try again in a moment.',
}

export function gameErrorCode(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return Object.keys(GAME_ERRORS).find((code) => message.includes(code)) ?? null
}

export function gameErrorMessage(error: unknown): string {
  const code = gameErrorCode(error)
  return code ? (GAME_ERRORS[code] ?? errorMessage(error)) : errorMessage(error)
}
