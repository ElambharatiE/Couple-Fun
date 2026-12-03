import { createChatCompletion, type AiConfig, type FetchLike } from './ai-client.ts'
import { AppError } from './errors.ts'
import { runAuthedPost, type BaseDeps } from './handler-base.ts'
import { jsonResponse, readJsonBody } from './http.ts'
import { parseAssistantOutput } from './parsers.ts'
import { buildAssistantMessages } from './prompts.ts'
import { enforceRateLimits, RATE_POLICY } from './rate-limit.ts'
import { ASSISTANT_DISCLAIMER, detectSafetyConcerns, SUPPORT_RESOURCES } from './safety.ts'
import { parseAssistantRequest } from './validation.ts'

export interface AssistantDeps extends BaseDeps {
  aiConfig: AiConfig | null
  fetch: FetchLike
  /** The caller's active couple id, or null when they are not in an active couple. */
  getActiveCoupleId: (userId: string) => Promise<string | null>
  checkRateLimit: (userId: string, bucket: string, max: number, windowSeconds: number) => Promise<boolean>
  recordUsage: (userId: string, kind: string) => Promise<void>
}

export const MAX_ASSISTANT_BODY_BYTES = 8 * 1024

export function handleAssistantRequest(req: Request, deps: AssistantDeps): Promise<Response> {
  return runAuthedPost(req, deps, async ({ req: request, user, cors }) => {
    if (!deps.aiConfig) throw new AppError('AI_NOT_CONFIGURED')
    const parsed = parseAssistantRequest(await readJsonBody(request, MAX_ASSISTANT_BODY_BYTES))

    if (!(await deps.getActiveCoupleId(user.id))) throw new AppError('NOT_IN_COUPLE')

    const safety = detectSafetyConcerns(...Object.values(parsed.inputs))
    if (safety.flagged) {
      throw new AppError('SAFETY_CONCERN', `This sounds like it may need real support. ${SUPPORT_RESOURCES.join(' ')}`)
    }

    await enforceRateLimits(RATE_POLICY.assistant, (bucket, max, windowSeconds) =>
      deps.checkRateLimit(user.id, bucket, max, windowSeconds),
    )
    await deps.recordUsage(user.id, parsed.kind)

    const text = await createChatCompletion({
      config: deps.aiConfig,
      fetch: deps.fetch,
      messages: buildAssistantMessages(parsed),
      temperature: 0.8,
      maxTokens: 1500,
    })
    const result = parseAssistantOutput(parsed.kind, text)
    return jsonResponse(200, { ...result, disclaimer: ASSISTANT_DISCLAIMER }, cors)
  })
}
