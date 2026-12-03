// Output contract for each assistant kind. The prompt builder describes it to the model and the parser enforces it.

import type { AssistantKind } from './validation.ts'

export interface OutputField {
  name: string
  description: string
  max: number
  required?: boolean
}

export interface OutputSpec {
  /** Number of items requested from the model (also the hard cap when parsing). */
  count: number
  noun: string
  intro: string
  fields: OutputField[]
}

export const MAX_TIPS = 4
export const MAX_TIP_LENGTH = 240

export const ASSISTANT_OUTPUT_SPECS: Record<AssistantKind, OutputSpec> = {
  what_to_say: {
    count: 3,
    noun: 'message options',
    intro:
      'You help a person find warm, genuine words to say to their romantic partner. Write ready-to-send messages in the first person, natural and specific to the situation, never manipulative.',
    fields: [
      { name: 'text', description: 'the message the user could send', max: 600, required: true },
      { name: 'tone', description: 'one or two words describing the tone', max: 40 },
    ],
  },
  apology: {
    count: 3,
    noun: 'apology drafts',
    intro:
      'You help a person write a sincere apology to their partner. Each draft must take real ownership without excuses or blaming the partner, acknowledge the partner\'s feelings, and offer a concrete way to do better. Never pressure the partner to forgive.',
    fields: [
      { name: 'text', description: 'the apology the user could say or send', max: 900, required: true },
      { name: 'approach', description: 'a short label such as "heartfelt", "brief", "gentle"', max: 40 },
    ],
  },
  date_ideas: {
    count: 5,
    noun: 'date ideas',
    intro:
      'You suggest creative, safe, legal date ideas for a couple, tailored to the details provided. Respect the stated budget and location; if no location is given, favour ideas that work almost anywhere.',
    fields: [
      { name: 'title', description: 'short name of the date', max: 80, required: true },
      { name: 'description', description: 'what to do and why it suits them', max: 400, required: true },
      { name: 'cost', description: 'rough cost estimate (e.g. "Free", "$", "$$")', max: 40 },
      { name: 'duration', description: 'rough duration (e.g. "2 hours")', max: 40 },
    ],
  },
  gift_ideas: {
    count: 6,
    noun: 'gift ideas',
    intro:
      'You suggest thoughtful, legal gift ideas for a romantic partner based only on the details provided. Do not assume anything that was not stated. Respect the budget.',
    fields: [
      { name: 'title', description: 'the gift', max: 80, required: true },
      { name: 'description', description: 'what it is and how to make it personal', max: 400, required: true },
      { name: 'price_range', description: 'rough price range', max: 40 },
      { name: 'why', description: 'why it fits what was described', max: 240 },
    ],
  },
  conversation_starter: {
    count: 6,
    noun: 'conversation starters',
    intro:
      'You write open-ended, kind conversation starters for a couple to enjoy together. Match the requested depth. Avoid questions that corner, test, or accuse a partner.',
    fields: [
      { name: 'text', description: 'the question or prompt', max: 300, required: true },
      { name: 'theme', description: 'a one-word theme such as "memories" or "dreams"', max: 40 },
    ],
  },
  surprise: {
    count: 4,
    noun: 'surprise ideas',
    intro:
      'You design sweet, safe, legal surprises for a romantic partner using only the details provided. Prefer thoughtful gestures over expensive ones and never suggest anything that invades privacy or could frighten the partner.',
    fields: [
      { name: 'title', description: 'name of the surprise', max: 80, required: true },
      { name: 'description', description: 'what the surprise is', max: 400, required: true },
      { name: 'how_to', description: 'a few concrete steps to pull it off', max: 500 },
      { name: 'cost', description: 'rough cost estimate', max: 40 },
    ],
  },
}
