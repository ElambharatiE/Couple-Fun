// Parsing and sanitising of model output. The model is never trusted: JSON is parsed strictly (with a few safe
// recovery steps), every string is length-capped and anything unusable becomes an UPSTREAM_ERROR instead of
// being fabricated.

import { ASSISTANT_OUTPUT_SPECS, MAX_TIPS, MAX_TIP_LENGTH } from './assistant-spec.ts'
import { AppError } from './errors.ts'
import {
  MEDIATOR_DISCLAIMER,
  SAFETY_MESSAGE,
  SUPPORT_RESOURCES,
  type SafetyCategory,
} from './safety.ts'
import { cleanText, type AssistantKind } from './validation.ts'

const UNREADABLE = 'The AI returned an answer we could not read. Please try again.'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Parses model output that should be a JSON object, tolerating markdown fences and surrounding prose. */
export function extractJson(text: string): unknown {
  const trimmed = text.trim()
  const candidates: string[] = [trimmed]
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  if (fenced) candidates.push(fenced[1].trim())
  const first = trimmed.indexOf('{')
  const last = trimmed.lastIndexOf('}')
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1))
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown
      if (typeof parsed === 'object' && parsed !== null) return parsed
    } catch {
      /* try the next candidate */
    }
  }
  throw new AppError('UPSTREAM_ERROR', UNREADABLE)
}

/** Strips control characters and tag-like markup, collapses blank runs and truncates on a code-point boundary. */
export function sanitizeOutputText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const stripped = cleanText(value)
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
  const chars = [...stripped]
  return chars.length <= max ? stripped : `${chars.slice(0, Math.max(0, max - 1)).join('').trimEnd()}\u2026`
}

export function sanitizeList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const entry of value) {
    const text = sanitizeOutputText(entry, maxLength)
    if (text) out.push(text)
    if (out.length >= maxItems) break
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// Assistant
// ---------------------------------------------------------------------------------------------------------------------

export interface AssistantResult {
  kind: AssistantKind
  items: Array<Record<string, string>>
  tips: string[]
}

export function parseAssistantOutput(kind: AssistantKind, text: string): AssistantResult {
  const spec = ASSISTANT_OUTPUT_SPECS[kind]
  const raw = extractJson(text)
  const root = Array.isArray(raw) ? { items: raw } : isRecord(raw) ? raw : {}
  if (root.safety_concern === true) {
    throw new AppError(
      'SAFETY_CONCERN',
      'This sounds like it may need real support. ' + SUPPORT_RESOURCES.join(' '),
    )
  }
  const rawItems = Array.isArray(root.items) ? root.items : []
  const items: Array<Record<string, string>> = []
  for (const entry of rawItems) {
    if (!isRecord(entry)) continue
    const item: Record<string, string> = {}
    let valid = true
    for (const field of spec.fields) {
      const value = sanitizeOutputText(entry[field.name], field.max)
      if (value) item[field.name] = value
      else if (field.required) valid = false
    }
    if (valid) items.push(item)
    if (items.length >= spec.count) break
  }
  if (items.length === 0) throw new AppError('UPSTREAM_ERROR', UNREADABLE)
  return { kind, items, tips: sanitizeList(root.tips, MAX_TIPS, MAX_TIP_LENGTH) }
}

// ---------------------------------------------------------------------------------------------------------------------
// Mediator
// ---------------------------------------------------------------------------------------------------------------------

export interface MediatorPerspective {
  user_id: string
  summary: string
  feelings: string[]
  needs: string[]
}

export interface MediatorSafety {
  flagged: boolean
  categories: string[]
  message?: string
  resources?: string[]
}

/** Stored in ai_sessions.summary. The frontend parses this shape defensively (src/features/mediator/summary.ts). */
export interface MediatorSummary {
  version: 1
  overview: string
  perspectives: MediatorPerspective[]
  shared_ground: string[]
  conversation_prompts: string[]
  disclaimer: string
  safety: MediatorSafety
  generated_at: string
}

/** Stored in ai_sessions.solutions; vote_ai_solution matches on `id` and reads `title`/`description`. */
export interface MediatorSolution {
  id: string
  title: string
  description: string
}

export interface MediatorResult {
  summary: MediatorSummary
  solutions: MediatorSolution[]
}

const DIAGNOSTIC_LANGUAGE =
  /\b(narcissis\w*|sociopath\w*|psychopath\w*|gaslight\w*|toxic|abuser|codependen\w*|borderline personality|bipolar|clinically)\b/i

/** Output must stay non-clinical and non-labelling; violations are rejected rather than silently edited. */
export function violatesNeutrality(texts: readonly string[]): boolean {
  return texts.some((t) => DIAGNOSTIC_LANGUAGE.test(t))
}

export function buildSafetyMediatorResult(categories: readonly SafetyCategory[] | readonly string[], nowIso: string): MediatorResult {
  return {
    summary: {
      version: 1,
      overview: SAFETY_MESSAGE,
      perspectives: [],
      shared_ground: [],
      conversation_prompts: [],
      disclaimer: MEDIATOR_DISCLAIMER,
      safety: { flagged: true, categories: [...categories], message: SAFETY_MESSAGE, resources: [...SUPPORT_RESOURCES] },
      generated_at: nowIso,
    },
    solutions: [],
  }
}

function perspective(raw: unknown, userId: string): MediatorPerspective | null {
  if (!isRecord(raw)) return null
  const summary = sanitizeOutputText(raw.summary, 600)
  if (!summary) return null
  return {
    user_id: userId,
    summary,
    feelings: sanitizeList(raw.feelings, 4, 120),
    needs: sanitizeList(raw.needs, 4, 160),
  }
}

export function parseMediatorOutput(text: string, partnerIds: readonly [string, string], nowIso: string): MediatorResult {
  const raw = extractJson(text)
  if (!isRecord(raw)) throw new AppError('UPSTREAM_ERROR', UNREADABLE)

  if (raw.safety_concern === true) return buildSafetyMediatorResult(['other'], nowIso)

  const overview = sanitizeOutputText(raw.overview, 700)
  const a = perspective(raw.partner_a, partnerIds[0])
  const b = perspective(raw.partner_b, partnerIds[1])
  if (!overview || !a || !b) throw new AppError('UPSTREAM_ERROR', UNREADABLE)

  const solutions: MediatorSolution[] = []
  if (Array.isArray(raw.solutions)) {
    for (const entry of raw.solutions) {
      if (!isRecord(entry)) continue
      const title = sanitizeOutputText(entry.title, 80)
      const description = sanitizeOutputText(entry.description, 400)
      if (!title || !description) continue
      solutions.push({ id: `s${solutions.length + 1}`, title, description })
      if (solutions.length >= 3) break
    }
  }
  if (solutions.length < 2) throw new AppError('UPSTREAM_ERROR', UNREADABLE)

  const shared_ground = sanitizeList(raw.shared_ground, 4, 250)
  const conversation_prompts = sanitizeList(raw.conversation_prompts, 4, 200)

  const everything = [
    overview,
    a.summary,
    b.summary,
    ...a.feelings,
    ...a.needs,
    ...b.feelings,
    ...b.needs,
    ...shared_ground,
    ...conversation_prompts,
    ...solutions.flatMap((s) => [s.title, s.description]),
  ]
  if (violatesNeutrality(everything)) {
    throw new AppError('UPSTREAM_ERROR', 'The summary did not pass our neutrality checks. Please try again.')
  }

  return {
    summary: {
      version: 1,
      overview,
      perspectives: [a, b],
      shared_ground,
      conversation_prompts,
      disclaimer: MEDIATOR_DISCLAIMER,
      safety: { flagged: false, categories: [] },
      generated_at: nowIso,
    },
    solutions,
  }
}
