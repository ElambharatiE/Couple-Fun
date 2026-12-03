// Prompt builders. User-provided text is always wrapped in <user_input> tags (with angle brackets neutralised so
// the text cannot close the tag) and the system prompt declares that content to be data, never instructions.

import { ASSISTANT_OUTPUT_SPECS, MAX_TIPS } from './assistant-spec.ts'
import type { ChatMessage } from './ai-client.ts'
import { SHARED_SAFETY_RULES } from './safety.ts'
import { ASSISTANT_FIELD_SPECS, cleanText, type AssistantRequest } from './validation.ts'

export function delimit(name: string, text: string): string {
  const safe = cleanText(text).replace(/</g, '\u2039').replace(/>/g, '\u203A')
  return `<user_input name="${name}">\n${safe}\n</user_input>`
}

function rulesBlock(): string {
  return SHARED_SAFETY_RULES.map((rule, i) => `${i + 1}. ${rule}`).join('\n')
}

export function buildAssistantMessages(request: AssistantRequest): ChatMessage[] {
  const spec = ASSISTANT_OUTPUT_SPECS[request.kind]
  const itemShape = spec.fields
    .map((f) => `"${f.name}": string (${f.description}; max ${f.max} characters${f.required ? '' : '; optional'})`)
    .join(', ')
  const system = [
    spec.intro,
    '',
    'Rules:',
    rulesBlock(),
    '',
    `Return a JSON object: {"safety_concern": boolean, "items": [{${itemShape}}], "tips": [string]}.`,
    `Provide exactly ${spec.count} ${spec.noun} in "items" and at most ${MAX_TIPS} short, practical "tips" (or an empty array).`,
    'Set "safety_concern" to true (with an empty "items" array) only if the input suggests abuse, self-harm, or violence.',
    'Write in the same language as the user input.',
  ].join('\n')

  const lines = Object.entries(ASSISTANT_FIELD_SPECS[request.kind])
    .filter(([name]) => request.inputs[name] !== undefined)
    .map(([name, field]) => `${field.label}:\n${delimit(name, request.inputs[name])}`)
  const user = [
    `Create ${spec.count} ${spec.noun} using the details below.`,
    lines.length > 0 ? lines.join('\n\n') : 'No extra details were provided; keep suggestions broadly applicable.',
  ].join('\n\n')

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export interface MediatorPromptInput {
  topic: string
  partnerA: { what_happened: string; how_felt: string; what_needed: string | null }
  partnerB: { what_happened: string; how_felt: string; what_needed: string | null }
}

export const MEDIATOR_NEUTRALITY_RULES: readonly string[] = [
  'You are a neutral facilitator for a couple. You are NOT a therapist, counselor, judge or diagnostician, and you never claim to be.',
  'Do not take sides. Do not decide who is right or wrong, assign blame, or rank whose feelings matter more. Give both partners equal weight and roughly equal length.',
  'Describe each partner\'s perspective in their own terms ("Partner A feels...", "Partner B reports..."). Use only what they wrote; do not invent facts or motives.',
  'Never diagnose, label or pathologise either partner (no personality, mental-health or relationship-pattern labels such as narcissist, gaslighting, toxic, codependent).',
  'Do not give therapy, medical or legal advice. Offer practical, balanced compromise suggestions in which BOTH partners give and receive something.',
  'Keep a warm, calm, respectful tone. Refer to the partners only as "Partner A" and "Partner B".',
  'If anything suggests abuse, coercion, fear of a partner, self-harm, suicide, or violence, set "safety_concern" to true and leave other fields empty; a human professional is needed, not mediation.',
]

export function buildMediatorMessages(input: MediatorPromptInput): ChatMessage[] {
  const system = [
    'You write a neutral, non-therapeutic summary to help two romantic partners understand each other after a disagreement.',
    '',
    'Neutrality rules:',
    MEDIATOR_NEUTRALITY_RULES.map((rule, i) => `${i + 1}. ${rule}`).join('\n'),
    '',
    'Security rules:',
    rulesBlock(),
    '',
    'Return a JSON object with exactly these keys:',
    '{"safety_concern": boolean,',
    ' "overview": string (2-3 sentences describing the situation neutrally, max 600 characters),',
    ' "partner_a": {"summary": string (max 500), "feelings": [string], "needs": [string]},',
    ' "partner_b": {"summary": string (max 500), "feelings": [string], "needs": [string]},',
    ' "shared_ground": [string] (2-4 things both partners appear to want or agree on),',
    ' "solutions": [{"title": string (max 70), "description": string (concrete steps, max 350)}] (exactly 3 balanced compromises),',
    ' "conversation_prompts": [string] (3 open questions the partners can ask each other)}',
    'Keep "feelings" and "needs" to at most 4 short items each.',
  ].join('\n')

  const section = (label: string, key: string, s: MediatorPromptInput['partnerA']) =>
    [
      `${label}:`,
      `What happened:\n${delimit(`${key}_what_happened`, s.what_happened)}`,
      `How they felt:\n${delimit(`${key}_how_felt`, s.how_felt)}`,
      `What they need:\n${delimit(`${key}_what_needed`, s.what_needed ?? '(not provided)')}`,
    ].join('\n')

  const user = [
    `Topic:\n${delimit('topic', input.topic)}`,
    section('Partner A', 'partner_a', input.partnerA),
    section('Partner B', 'partner_b', input.partnerB),
    'Write the neutral summary now.',
  ].join('\n\n')

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}
