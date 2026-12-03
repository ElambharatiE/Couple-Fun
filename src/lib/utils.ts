import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?'
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')
}

const DB_MESSAGES: Record<string, string> = {
  insufficient_points: 'Not enough Love Points yet.',
  rate_limited: 'Too many attempts. Please wait a moment and try again.',
  not_in_couple: 'You need to be connected with your partner first.',
  already_in_couple: 'You are already connected to a couple.',
  invalid_code: 'That couple code does not look right.',
  not_your_turn: "It's not your turn yet.",
}

/** Maps machine-readable database exception codes to human-friendly copy. */
export function friendlyDbMessage(message: string): string {
  for (const [code, text] of Object.entries(DB_MESSAGES)) if (message.includes(code)) return text
  return message
}

export function errorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!error) return fallback
  if (typeof error === 'string') return friendlyDbMessage(error)
  if (typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
    return friendlyDbMessage((error as { message: string }).message) || fallback
  }
  return fallback
}

export function formatPoints(n: number): string {
  return new Intl.NumberFormat('en').format(n)
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

export function uuid(): string {
  return crypto.randomUUID()
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
