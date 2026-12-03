import { AppError } from './errors.ts'

export interface RateLimitRule {
  bucket: string
  max: number
  windowSeconds: number
}

/** Per-user limits, enforced through public.check_rate_limit (service role). */
export const RATE_POLICY = {
  assistant: [
    { bucket: 'ai_assistant', max: 20, windowSeconds: 3600 },
    { bucket: 'ai_assistant_day', max: 80, windowSeconds: 86_400 },
  ],
  mediator: [
    { bucket: 'ai_mediator', max: 6, windowSeconds: 3600 },
    { bucket: 'ai_mediator_day', max: 12, windowSeconds: 86_400 },
  ],
} as const satisfies Record<string, readonly RateLimitRule[]>

export type CheckRateLimit = (bucket: string, max: number, windowSeconds: number) => Promise<boolean>

/** Evaluates rules in order and throws RATE_LIMITED at the first exhausted bucket. */
export async function enforceRateLimits(rules: readonly RateLimitRule[], check: CheckRateLimit): Promise<void> {
  for (const rule of rules) {
    const allowed = await check(rule.bucket, rule.max, rule.windowSeconds)
    if (!allowed) throw new AppError('RATE_LIMITED')
  }
}
