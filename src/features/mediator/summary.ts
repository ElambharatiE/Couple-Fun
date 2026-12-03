import type { Json } from '@/types/database'

export interface Perspective {
  userId: string
  summary: string
  feelings: string[]
  needs: string[]
}

export interface MediatorSummaryView {
  overview: string
  perspectives: Perspective[]
  sharedGround: string[]
  conversationPrompts: string[]
  disclaimer: string
  safety: { flagged: boolean; message: string | null; resources: string[] }
  generatedAt: string | null
}

export interface Solution {
  id: string
  title: string
  description: string
}

export const CRISIS_TEXT =
  'If you or someone else is in immediate danger, contact local emergency services. In the US you can call or text 988 (Suicide & Crisis Lifeline) or call 1-800-799-7233 (National Domestic Violence Hotline). Elsewhere, findahelpline.com lists free local services.'

export const SESSION_STATUSES = ['collecting', 'summarized', 'agreed', 'closed'] as const
export type SessionStatus = (typeof SESSION_STATUSES)[number]

function isRecord(v: unknown): v is Record<string, Json> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : []
}

/** Defensive parse of ai_sessions.summary (jsonb written by the ai-mediator function). Returns null if unusable. */
export function parseSummary(value: Json | null | undefined): MediatorSummaryView | null {
  if (!isRecord(value)) return null
  const perspectives: Perspective[] = []
  if (Array.isArray(value.perspectives)) {
    for (const p of value.perspectives) {
      if (!isRecord(p)) continue
      const summary = str(p.summary)
      if (!summary) continue
      perspectives.push({ userId: str(p.user_id), summary, feelings: strList(p.feelings), needs: strList(p.needs) })
    }
  }
  const safetyRaw = isRecord(value.safety) ? value.safety : null
  const flagged = safetyRaw?.flagged === true
  const overview = str(value.overview)
  if (!overview && perspectives.length === 0 && !flagged) return null
  return {
    overview,
    perspectives,
    sharedGround: strList(value.shared_ground),
    conversationPrompts: strList(value.conversation_prompts),
    disclaimer: str(value.disclaimer),
    safety: {
      flagged,
      message: safetyRaw ? str(safetyRaw.message) || null : null,
      resources: safetyRaw ? strList(safetyRaw.resources) : [],
    },
    generatedAt: str(value.generated_at) || null,
  }
}

export function parseSolutions(value: Json | null | undefined): Solution[] {
  if (!Array.isArray(value)) return []
  const out: Solution[] = []
  for (const s of value) {
    if (!isRecord(s)) continue
    const id = str(s.id)
    const title = str(s.title)
    if (!id || !title) continue
    out.push({ id, title, description: str(s.description) })
  }
  return out
}

export function normalizeStatus(status: string): SessionStatus {
  return (SESSION_STATUSES as readonly string[]).includes(status) ? (status as SessionStatus) : 'collecting'
}

export interface VoteLike {
  user_id: string
  solution_id: string
}

export type VoteState =
  | { phase: 'none' }
  | { phase: 'waiting-partner'; mine: string }
  | { phase: 'partner-voted-first' }
  | { phase: 'agreed'; solutionId: string }
  | { phase: 'mismatch'; mine: string; theirs: string }

/**
 * RLS only reveals the partner's vote once both have voted, so `partner-voted-first` can't be observed;
 * a lone vote is always the viewer's own.
 */
export function voteState(votes: readonly VoteLike[], userId: string): VoteState {
  const mine = votes.find((v) => v.user_id === userId)
  const theirs = votes.find((v) => v.user_id !== userId)
  if (!mine && !theirs) return { phase: 'none' }
  if (mine && !theirs) return { phase: 'waiting-partner', mine: mine.solution_id }
  if (!mine && theirs) return { phase: 'partner-voted-first' }
  if (mine && theirs) {
    return mine.solution_id === theirs.solution_id
      ? { phase: 'agreed', solutionId: mine.solution_id }
      : { phase: 'mismatch', mine: mine.solution_id, theirs: theirs.solution_id }
  }
  return { phase: 'none' }
}

export function countSubmitted(statements: readonly { user_id: string }[]): number {
  return new Set(statements.map((s) => s.user_id)).size
}

export const STATEMENT_LIMITS = { topic: 140, what: 2000, felt: 1000, needed: 1000 } as const

export interface StatementDraft {
  what: string
  felt: string
  needed: string
}

export function validateStatement(d: StatementDraft): Partial<Record<keyof StatementDraft, string>> {
  const errors: Partial<Record<keyof StatementDraft, string>> = {}
  if (!d.what.trim()) errors.what = 'Describe what happened from your point of view.'
  else if (d.what.length > STATEMENT_LIMITS.what) errors.what = `Keep this under ${STATEMENT_LIMITS.what} characters.`
  if (!d.felt.trim()) errors.felt = 'Share how you felt.'
  else if (d.felt.length > STATEMENT_LIMITS.felt) errors.felt = `Keep this under ${STATEMENT_LIMITS.felt} characters.`
  if (d.needed.length > STATEMENT_LIMITS.needed) errors.needed = `Keep this under ${STATEMENT_LIMITS.needed} characters.`
  return errors
}
