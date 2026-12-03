// Dependency-free request validation. Every user-supplied value is type-checked, stripped of control characters
// and length-capped before it reaches a prompt or the database.

import { AppError } from './errors.ts'

export const ASSISTANT_KINDS = [
  'what_to_say',
  'apology',
  'date_ideas',
  'gift_ideas',
  'conversation_starter',
  'surprise',
] as const
export type AssistantKind = (typeof ASSISTANT_KINDS)[number]

export const TONES = ['sweet', 'playful', 'serious', 'supportive', 'flirty', 'gentle'] as const
export const BUDGETS = ['free', 'low', 'medium', 'high'] as const
export const DEPTHS = ['light', 'fun', 'deep'] as const
export const SETTINGS = ['home', 'out', 'either'] as const

export type FieldSpec =
  | { label: string; type: 'text'; max: number; required?: boolean }
  | { label: string; type: 'enum'; values: readonly string[]; required?: boolean }

/** Field names, caps and prompt labels for each assistant kind. The frontend mirrors these names. */
export const ASSISTANT_FIELD_SPECS: Record<AssistantKind, Record<string, FieldSpec>> = {
  what_to_say: {
    situation: { label: 'Situation', type: 'text', max: 600, required: true },
    mood: { label: 'Current mood', type: 'text', max: 60 },
    tone: { label: 'Preferred tone', type: 'enum', values: TONES },
    goal: { label: 'What I hope to achieve', type: 'text', max: 200 },
  },
  apology: {
    what_happened: { label: 'What happened', type: 'text', max: 600, required: true },
    partner_feelings: { label: 'How my partner may feel', type: 'text', max: 300 },
    tone: { label: 'Preferred tone', type: 'enum', values: TONES },
  },
  date_ideas: {
    location: { label: 'Location or setting', type: 'text', max: 100 },
    budget: { label: 'Budget level', type: 'enum', values: BUDGETS },
    mood: { label: 'Desired mood', type: 'text', max: 60 },
    interests: { label: 'Shared interests', type: 'text', max: 300 },
    occasion: { label: 'Occasion', type: 'text', max: 100 },
  },
  gift_ideas: {
    occasion: { label: 'Occasion', type: 'text', max: 100 },
    budget: { label: 'Budget', type: 'text', max: 60 },
    interests: { label: 'Their interests', type: 'text', max: 300 },
    about_them: { label: 'Other things I know about them', type: 'text', max: 300 },
  },
  conversation_starter: {
    depth: { label: 'Depth', type: 'enum', values: DEPTHS },
    context: { label: 'Context', type: 'text', max: 200 },
  },
  surprise: {
    occasion: { label: 'Occasion', type: 'text', max: 100 },
    budget: { label: 'Budget level', type: 'enum', values: BUDGETS },
    interests: { label: 'Their interests', type: 'text', max: 300 },
    setting: { label: 'Setting', type: 'enum', values: SETTINGS },
  },
}

export interface AssistantRequest {
  kind: AssistantKind
  inputs: Record<string, string>
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

export function cleanText(value: string): string {
  return value.replace(CONTROL_CHARS, '').replace(/\r\n?/g, '\n').trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isAssistantKind(value: unknown): value is AssistantKind {
  return typeof value === 'string' && (ASSISTANT_KINDS as readonly string[]).includes(value)
}

export function parseAssistantRequest(body: unknown): AssistantRequest {
  if (!isRecord(body)) throw new AppError('INVALID_INPUT', 'The request body must be a JSON object.')
  if (!isAssistantKind(body.kind)) throw new AppError('INVALID_INPUT', 'Unknown assistant kind.')
  const kind = body.kind
  const rawInputs = body.inputs === undefined ? {} : body.inputs
  if (!isRecord(rawInputs)) throw new AppError('INVALID_INPUT', '"inputs" must be an object.')

  const inputs: Record<string, string> = {}
  for (const [name, spec] of Object.entries(ASSISTANT_FIELD_SPECS[kind])) {
    const raw = rawInputs[name]
    if (raw === undefined || raw === null || raw === '') {
      if (spec.required) throw new AppError('INVALID_INPUT', `${spec.label} is required.`)
      continue
    }
    if (typeof raw !== 'string') throw new AppError('INVALID_INPUT', `${spec.label} must be text.`)
    const text = cleanText(raw)
    if (!text) {
      if (spec.required) throw new AppError('INVALID_INPUT', `${spec.label} is required.`)
      continue
    }
    if (spec.type === 'enum') {
      if (!spec.values.includes(text)) throw new AppError('INVALID_INPUT', `${spec.label} is not a valid choice.`)
    } else if ([...text].length > spec.max) {
      throw new AppError('INVALID_INPUT', `${spec.label} must be at most ${spec.max} characters.`)
    }
    inputs[name] = text
  }
  return { kind, inputs }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function parseMediatorRequest(body: unknown): { sessionId: string } {
  if (!isRecord(body) || typeof body.session_id !== 'string' || !UUID.test(body.session_id)) {
    throw new AppError('INVALID_INPUT', '"session_id" must be a valid id.')
  }
  return { sessionId: body.session_id.toLowerCase() }
}

export function parseDeleteAccountRequest(body: unknown): void {
  if (!isRecord(body) || body.confirm !== 'DELETE') {
    throw new AppError('INVALID_INPUT', 'Send { "confirm": "DELETE" } to delete your account.')
  }
}
