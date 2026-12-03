import type { AssistantKind, AssistantResponse } from '@/api/ai'

export interface TextField {
  name: string
  label: string
  type: 'text' | 'textarea'
  max: number
  required?: boolean
  placeholder?: string
}

export interface SelectField {
  name: string
  label: string
  type: 'select'
  options: ReadonlyArray<{ value: string; label: string }>
  required?: boolean
}

export type FormField = TextField | SelectField

export interface AssistantTab {
  kind: AssistantKind
  label: string
  blurb: string
  submitLabel: string
  fields: FormField[]
}

const TONE_OPTIONS = [
  { value: '', label: 'Any' },
  { value: 'sweet', label: 'Sweet' },
  { value: 'playful', label: 'Playful' },
  { value: 'serious', label: 'Serious' },
  { value: 'supportive', label: 'Supportive' },
  { value: 'flirty', label: 'Flirty' },
  { value: 'gentle', label: 'Gentle' },
] as const

const BUDGET_OPTIONS = [
  { value: '', label: 'Any' },
  { value: 'free', label: 'Free' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'Splurge' },
] as const

/** Field names and caps mirror supabase/functions/_shared/validation.ts. */
export const ASSISTANT_TABS: AssistantTab[] = [
  {
    kind: 'what_to_say',
    label: 'What to Say',
    blurb: 'Not sure how to word something? Describe the moment and get message ideas.',
    submitLabel: 'Suggest messages',
    fields: [
      { name: 'situation', label: 'What is going on?', type: 'textarea', max: 600, required: true, placeholder: 'e.g. They had a stressful week and I want to cheer them up' },
      { name: 'mood', label: 'Current mood', type: 'text', max: 60, placeholder: 'e.g. tired, excited' },
      { name: 'tone', label: 'Tone', type: 'select', options: TONE_OPTIONS },
      { name: 'goal', label: 'What do you hope for?', type: 'text', max: 200 },
    ],
  },
  {
    kind: 'apology',
    label: 'Apology Helper',
    blurb: 'Draft a sincere apology that owns your part without excuses.',
    submitLabel: 'Draft apologies',
    fields: [
      { name: 'what_happened', label: 'What happened?', type: 'textarea', max: 600, required: true },
      { name: 'partner_feelings', label: 'How might they feel?', type: 'text', max: 300 },
      { name: 'tone', label: 'Tone', type: 'select', options: TONE_OPTIONS },
    ],
  },
  {
    kind: 'date_ideas',
    label: 'Date Ideas',
    blurb: 'Fresh date ideas that fit your budget and mood.',
    submitLabel: 'Find date ideas',
    fields: [
      { name: 'location', label: 'Where?', type: 'text', max: 100, placeholder: 'City, neighbourhood or "at home"' },
      { name: 'budget', label: 'Budget', type: 'select', options: BUDGET_OPTIONS },
      { name: 'mood', label: 'Mood', type: 'text', max: 60, placeholder: 'cozy, adventurous...' },
      { name: 'interests', label: 'Shared interests', type: 'text', max: 300 },
      { name: 'occasion', label: 'Occasion', type: 'text', max: 100 },
    ],
  },
  {
    kind: 'gift_ideas',
    label: 'Gift Assistant',
    blurb: 'Thoughtful gift ideas based only on what you tell us here.',
    submitLabel: 'Suggest gifts',
    fields: [
      { name: 'occasion', label: 'Occasion', type: 'text', max: 100, placeholder: 'Birthday, anniversary...' },
      { name: 'budget', label: 'Budget', type: 'text', max: 60, placeholder: 'e.g. under $50' },
      { name: 'interests', label: 'Their interests', type: 'text', max: 300 },
      { name: 'about_them', label: 'Anything else about them', type: 'text', max: 300 },
    ],
  },
  {
    kind: 'conversation_starter',
    label: 'Conversation Starter',
    blurb: 'Questions to get a real conversation going.',
    submitLabel: 'Get conversation starters',
    fields: [
      {
        name: 'depth',
        label: 'Depth',
        type: 'select',
        options: [
          { value: '', label: 'Any' },
          { value: 'light', label: 'Light' },
          { value: 'fun', label: 'Fun' },
          { value: 'deep', label: 'Deep' },
        ],
      },
      { name: 'context', label: 'Context', type: 'text', max: 200, placeholder: 'e.g. long drive, quiet evening' },
    ],
  },
  {
    kind: 'surprise',
    label: 'Surprise Generator',
    blurb: 'Plan a surprise that feels personal.',
    submitLabel: 'Generate surprises',
    fields: [
      { name: 'occasion', label: 'Occasion', type: 'text', max: 100 },
      { name: 'budget', label: 'Budget', type: 'select', options: BUDGET_OPTIONS },
      { name: 'interests', label: 'Their interests', type: 'text', max: 300 },
      {
        name: 'setting',
        label: 'Setting',
        type: 'select',
        options: [
          { value: '', label: 'Either' },
          { value: 'home', label: 'At home' },
          { value: 'out', label: 'Out and about' },
        ],
      },
    ],
  },
]

const MODE_TO_KIND: Record<string, AssistantKind> = {
  say: 'what_to_say',
  message: 'what_to_say',
  what_to_say: 'what_to_say',
  apology: 'apology',
  sorry: 'apology',
  date: 'date_ideas',
  dates: 'date_ideas',
  date_ideas: 'date_ideas',
  gift: 'gift_ideas',
  gifts: 'gift_ideas',
  gift_ideas: 'gift_ideas',
  starter: 'conversation_starter',
  conversation: 'conversation_starter',
  conversation_starter: 'conversation_starter',
  surprise: 'surprise',
}

export const DEFAULT_KIND: AssistantKind = 'what_to_say'

/** Maps the `?mode=` query value (e.g. `gift`) to a tab; unknown values fall back to the first tab. */
export function kindFromMode(mode: string | null | undefined): AssistantKind {
  if (!mode) return DEFAULT_KIND
  const key = mode.trim().toLowerCase()
  return Object.prototype.hasOwnProperty.call(MODE_TO_KIND, key) ? MODE_TO_KIND[key] : DEFAULT_KIND
}

export function tabFor(kind: AssistantKind): AssistantTab {
  return ASSISTANT_TABS.find((t) => t.kind === kind) ?? ASSISTANT_TABS[0]
}

export type FormErrors = Record<string, string>

export function validateForm(kind: AssistantKind, values: Record<string, string>): FormErrors {
  const errors: FormErrors = {}
  for (const f of tabFor(kind).fields) {
    const v = (values[f.name] ?? '').trim()
    if (f.required && !v) errors[f.name] = 'This is needed to give you good suggestions.'
    else if (f.type !== 'select' && v.length > f.max) errors[f.name] = `Keep this under ${f.max} characters.`
  }
  return errors
}

/** Only non-empty, trimmed values of known fields are sent. */
export function buildInputs(kind: AssistantKind, values: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of tabFor(kind).fields) {
    const v = (values[f.name] ?? '').trim()
    if (v) out[f.name] = f.type === 'select' ? v : v.slice(0, f.max)
  }
  return out
}

export interface ResultCard {
  key: string
  title: string | null
  body: string
  meta: Array<{ label: string; value: string }>
  copyText: string
}

const BODY_KEYS = ['text', 'description'] as const

const META_LABELS: Record<string, string> = {
  tone: 'Tone',
  approach: 'Approach',
  cost: 'Cost',
  duration: 'Time',
  price_range: 'Price',
  why: 'Why it fits',
  theme: 'Theme',
  how_to: 'How to pull it off',
}

/** Turns the function's generic items into display cards and the text that gets copied. */
export function toCards(response: Pick<AssistantResponse, 'items'>): ResultCard[] {
  const cards: ResultCard[] = []
  response.items.forEach((item, i) => {
    const title = item.title?.trim() || null
    const body = BODY_KEYS.map((k) => item[k]?.trim()).find(Boolean) ?? ''
    if (!title && !body) return
    const meta = Object.entries(META_LABELS)
      .map(([key, label]) => ({ label, value: item[key]?.trim() ?? '' }))
      .filter((m) => m.value)
    // Message-style kinds copy just the text; idea-style kinds copy the whole card.
    const copyText = title ? [title, body, ...meta.map((m) => `${m.label}: ${m.value}`)].filter(Boolean).join('\n') : body
    cards.push({ key: `${i}-${(title ?? body).slice(0, 20)}`, title, body, meta, copyText })
  })
  return cards
}
