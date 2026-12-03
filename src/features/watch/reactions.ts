export const REACTION_EVENT = 'reaction'
export const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🔥', '👏', '😍', '🥹'] as const
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number]

/** Only whitelisted emoji are accepted from the network, so a malformed message can never inject arbitrary text. */
export function parseReaction(payload: unknown): ReactionEmoji | null {
  if (typeof payload !== 'object' || payload === null) return null
  const emoji = (payload as { emoji?: unknown }).emoji
  return REACTION_EMOJIS.find((e) => e === emoji) ?? null
}

export const MAX_VISIBLE_REACTIONS = 24
export const REACTION_MIN_GAP_MS = 120

/** Appends a reaction and keeps only the newest `max`. */
export function pushReaction<T>(list: readonly T[], item: T, max = MAX_VISIBLE_REACTIONS): T[] {
  const next = [...list, item]
  return next.length > max ? next.slice(next.length - max) : next
}

export function canSendReaction(lastSentAtMs: number, nowMs: number): boolean {
  return nowMs - lastSentAtMs >= REACTION_MIN_GAP_MS
}
