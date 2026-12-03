import { describe, expect, it, vi } from 'vitest'
import { handleAssistantRequest, type AssistantDeps } from './assistant-handler.ts'
import { handleDeleteAccountRequest, listAllFiles, planStoragePrefixes, type DeleteAccountDeps, type StorageEntry } from './delete-account.ts'
import { handleMediatorRequest, type MediatorDeps, type MediatorSessionRow, type StatementRow } from './mediator-handler.ts'

const ORIGIN = 'http://localhost:5173'
const SESSION_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://fn.example/x', {
    method: 'POST',
    headers: { Authorization: 'Bearer tokentokentoken', Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

function completion(payload: unknown): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }), { status: 200 })
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code
}

function assistantDeps(overrides: Partial<AssistantDeps> = {}): AssistantDeps {
  return {
    allowedOrigins: [ORIGIN],
    aiConfig: { apiKey: 'k', baseUrl: 'https://llm.example/v1', model: 'm' },
    fetch: vi.fn().mockResolvedValue(completion({ items: [{ text: 'You mean the world to me.', tone: 'sweet' }], tips: [] })),
    authenticate: async () => ({ id: 'u1' }),
    getActiveCoupleId: async () => 'c1',
    checkRateLimit: async () => true,
    recordUsage: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

describe('ai-assistant handler', () => {
  const body = { kind: 'what_to_say', inputs: { situation: 'Long day apart' } }

  it('returns structured output, records usage, and sets CORS only for allowed origins', async () => {
    const deps = assistantDeps()
    const res = await handleAssistantRequest(post(body), deps)
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    const json = (await res.json()) as { kind: string; items: unknown[]; disclaimer: string }
    expect(json.kind).toBe('what_to_say')
    expect(json.items).toHaveLength(1)
    expect(json.disclaimer).toBeTruthy()
    expect(deps.recordUsage).toHaveBeenCalledWith('u1', 'what_to_say')

    const other = await handleAssistantRequest(post(body, { Origin: 'https://evil.example' }), assistantDeps())
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('answers preflight without auth', async () => {
    const res = await handleAssistantRequest(new Request('https://fn.example/x', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), assistantDeps())
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
  })

  it('requires a valid JWT', async () => {
    const noHeader = new Request('https://fn.example/x', { method: 'POST', body: JSON.stringify(body) })
    expect(await errorCode(await handleAssistantRequest(noHeader, assistantDeps()))).toBe('UNAUTHORIZED')
    const bad = await handleAssistantRequest(post(body), assistantDeps({ authenticate: async () => null }))
    expect(bad.status).toBe(401)
  })

  it('answers 503 AI_NOT_CONFIGURED and never calls the provider when the key is missing', async () => {
    const deps = assistantDeps({ aiConfig: null })
    const res = await handleAssistantRequest(post(body), deps)
    expect(res.status).toBe(503)
    expect(await errorCode(res)).toBe('AI_NOT_CONFIGURED')
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('rejects users without an active couple before spending quota or tokens', async () => {
    const deps = assistantDeps({ getActiveCoupleId: async () => null, checkRateLimit: vi.fn() })
    const res = await handleAssistantRequest(post(body), deps)
    expect(res.status).toBe(403)
    expect(await errorCode(res)).toBe('NOT_IN_COUPLE')
    expect(deps.checkRateLimit).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('returns 429 RATE_LIMITED without calling the provider', async () => {
    const deps = assistantDeps({ checkRateLimit: async () => false })
    const res = await handleAssistantRequest(post(body), deps)
    expect(res.status).toBe(429)
    expect(await errorCode(res)).toBe('RATE_LIMITED')
    expect(deps.fetch).not.toHaveBeenCalled()
    expect(deps.recordUsage).not.toHaveBeenCalled()
  })

  it('validates input and body size', async () => {
    expect(await errorCode(await handleAssistantRequest(post({ kind: 'what_to_say', inputs: {} }), assistantDeps()))).toBe('INVALID_INPUT')
    const huge = post({ kind: 'what_to_say', inputs: { situation: 'x'.repeat(20_000) } })
    expect(await errorCode(await handleAssistantRequest(huge, assistantDeps()))).toBe('PAYLOAD_TOO_LARGE')
  })

  it('routes crisis language to support resources instead of the model', async () => {
    const deps = assistantDeps()
    const res = await handleAssistantRequest(post({ kind: 'what_to_say', inputs: { situation: 'I want to die' } }), deps)
    expect(res.status).toBe(422)
    expect(deps.fetch).not.toHaveBeenCalled()
    expect(JSON.stringify(await res.json())).toContain('988')
  })

  it('does not leak unexpected errors', async () => {
    const deps = assistantDeps({ getActiveCoupleId: async () => { throw new Error('connection string postgres://secret') } })
    const res = await handleAssistantRequest(post(body), deps)
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('secret')
  })
})

// ---------------------------------------------------------------------------------------------------------------------

const STATEMENTS: StatementRow[] = [
  { user_id: 'u1', what_happened: 'I felt ignored at dinner', how_felt: 'sad', what_needed: 'attention' },
  { user_id: 'u2', what_happened: 'I was tired after work', how_felt: 'overwhelmed', what_needed: null },
]
const MEDIATOR_OUTPUT = {
  safety_concern: false,
  overview: 'A disagreement about an evening.',
  partner_a: { summary: 'A felt unseen.', feelings: ['sad'], needs: ['attention'] },
  partner_b: { summary: 'B was exhausted.', feelings: ['tired'], needs: ['rest'] },
  shared_ground: ['Both care about evenings together'],
  solutions: [
    { title: 'Phone-free dinners', description: 'Twice a week.' },
    { title: 'Rest first', description: '30 minutes to decompress.' },
    { title: 'Weekly check-in', description: 'Sunday.' },
  ],
  conversation_prompts: ['What helps you unwind?'],
}

function mediatorDeps(overrides: Partial<MediatorDeps> = {}, session?: Partial<MediatorSessionRow>) {
  let current: MediatorSessionRow = {
    id: SESSION_ID,
    couple_id: 'c1',
    status: 'collecting',
    topic: 'Dinner',
    summary: null,
    solutions: null,
    ...session,
  }
  const deps: MediatorDeps = {
    allowedOrigins: [ORIGIN],
    aiConfig: { apiKey: 'k', baseUrl: 'https://llm.example/v1', model: 'm' },
    fetch: vi.fn().mockResolvedValue(completion(MEDIATOR_OUTPUT)),
    now: () => new Date('2026-01-01T00:00:00Z'),
    authenticate: async () => ({ id: 'u1' }),
    getActiveCoupleId: async () => 'c1',
    loadSession: async () => current,
    loadStatements: async () => STATEMENTS,
    saveResult: vi.fn(async (_id, result) => {
      if (current.status !== 'collecting') return false
      current = { ...current, status: 'summarized', summary: result.summary, solutions: result.solutions }
      return true
    }),
    checkRateLimit: async () => true,
    recordUsage: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
  return { deps, get session() { return current } }
}

describe('ai-mediator handler', () => {
  const req = () => post({ session_id: SESSION_ID })

  it('summarises once both statements exist, writes status/summary/solutions, and is idempotent', async () => {
    const ctx = mediatorDeps()
    const res = await handleMediatorRequest(req(), ctx.deps)
    expect(res.status).toBe(200)
    const json = (await res.json()) as { status: string; cached: boolean; solutions: Array<{ id: string }>; summary: { perspectives: unknown[] } }
    expect(json.status).toBe('summarized')
    expect(json.cached).toBe(false)
    expect(json.solutions.map((s) => s.id)).toEqual(['s1', 's2', 's3'])
    expect(json.summary.perspectives).toHaveLength(2)
    expect(ctx.session.status).toBe('summarized')

    const again = await handleMediatorRequest(req(), ctx.deps)
    expect(((await again.json()) as { cached: boolean }).cached).toBe(true)
    expect(ctx.deps.fetch).toHaveBeenCalledTimes(1)
    expect(ctx.deps.saveResult).toHaveBeenCalledTimes(1)
  })

  it('never sends real user ids or names to the provider', async () => {
    const ctx = mediatorDeps()
    await handleMediatorRequest(req(), ctx.deps)
    const sent = (ctx.deps.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body as string
    expect(sent).not.toContain('u1')
    expect(sent).toContain('Partner A')
  })

  it('waits for both statements (409) without calling the provider', async () => {
    const ctx = mediatorDeps({ loadStatements: async () => [STATEMENTS[0]] })
    const res = await handleMediatorRequest(req(), ctx.deps)
    expect(res.status).toBe(409)
    expect(await errorCode(res)).toBe('STATEMENTS_PENDING')
    expect(ctx.deps.fetch).not.toHaveBeenCalled()
  })

  it('hides sessions from other couples and rejects non-members', async () => {
    const other = mediatorDeps({}, { couple_id: 'someone-else' })
    expect(await errorCode(await handleMediatorRequest(req(), other.deps))).toBe('NOT_FOUND')
    const missing = mediatorDeps({ loadSession: async () => null })
    expect((await handleMediatorRequest(req(), missing.deps)).status).toBe(404)
    const stranger = mediatorDeps({ getActiveCoupleId: async () => null })
    expect(await errorCode(await handleMediatorRequest(req(), stranger.deps))).toBe('NOT_IN_COUPLE')
    expect(other.deps.loadStatements).toBeDefined()
  })

  it('returns AI_NOT_CONFIGURED only when generation is needed, but still serves stored summaries', async () => {
    const needs = mediatorDeps({ aiConfig: null })
    expect(await errorCode(await handleMediatorRequest(req(), needs.deps))).toBe('AI_NOT_CONFIGURED')
    const done = mediatorDeps({ aiConfig: null }, { status: 'summarized', summary: { overview: 'x' }, solutions: [] })
    expect((await handleMediatorRequest(req(), done.deps)).status).toBe(200)
  })

  it('rejects closed sessions that never had a summary', async () => {
    const closed = mediatorDeps({}, { status: 'closed' })
    expect(await errorCode(await handleMediatorRequest(req(), closed.deps))).toBe('SESSION_CLOSED')
  })

  it('enforces the rate limit before the provider is called', async () => {
    const ctx = mediatorDeps({ checkRateLimit: async () => false })
    expect((await handleMediatorRequest(req(), ctx.deps)).status).toBe(429)
    expect(ctx.deps.fetch).not.toHaveBeenCalled()
  })

  it('escalates abuse/self-harm language to static support guidance with no model call and no solutions', async () => {
    const flagged: StatementRow[] = [{ ...STATEMENTS[0], what_happened: 'He hit me again and I am scared' }, STATEMENTS[1]]
    const ctx = mediatorDeps({ loadStatements: async () => flagged })
    const res = await handleMediatorRequest(req(), ctx.deps)
    const json = (await res.json()) as { solutions: unknown[]; summary: { safety: { flagged: boolean; resources: string[] } } }
    expect(res.status).toBe(200)
    expect(ctx.deps.fetch).not.toHaveBeenCalled()
    expect(json.solutions).toEqual([])
    expect(json.summary.safety.flagged).toBe(true)
    expect(json.summary.safety.resources.join(' ')).toContain('988')
  })

  it('returns the stored result when a concurrent request already saved one', async () => {
    const ctx = mediatorDeps()
    const stored = { overview: 'already there' }
    let loads = 0
    ctx.deps.loadSession = async () => {
      loads += 1
      return { ...ctx.session, status: loads === 1 ? 'collecting' : 'summarized', summary: loads === 1 ? null : stored, solutions: [] }
    }
    ctx.deps.saveResult = async () => false
    const res = await handleMediatorRequest(req(), ctx.deps)
    expect(((await res.json()) as { cached: boolean; summary: unknown }).summary).toEqual(stored)
  })
})

// ---------------------------------------------------------------------------------------------------------------------

describe('delete-account', () => {
  it('plans storage cleanup: own files always, whole couple folder only when orphaned or inactive', () => {
    expect(
      planStoragePrefixes('u1', [
        { coupleId: 'c-active', coupleStatus: 'active', otherLiveMembers: 1 },
        { coupleId: 'c-old', coupleStatus: 'disconnected', otherLiveMembers: 0 },
        { coupleId: 'c-pending', coupleStatus: 'pending', otherLiveMembers: 0 },
      ]),
    ).toEqual([
      { bucket: 'avatars', prefix: 'u1' },
      { bucket: 'couple-media', prefix: 'c-active/u1' },
      { bucket: 'couple-media', prefix: 'c-old' },
      { bucket: 'couple-media', prefix: 'c-pending' },
    ])
    expect(planStoragePrefixes('u1', [{ coupleId: 'c', coupleStatus: 'active', otherLiveMembers: 0 }])).toContainEqual({ bucket: 'couple-media', prefix: 'c' })
  })

  it('lists nested folders with pagination', async () => {
    const tree: Record<string, StorageEntry[]> = {
      c1: [{ name: 'u1', isFolder: true }, { name: 'u2', isFolder: true }],
      'c1/u1': Array.from({ length: 150 }, (_, i) => ({ name: `f${i}.png`, isFolder: false })),
      'c1/u2': [{ name: 'x.png', isFolder: false }],
    }
    const list = vi.fn(async (_bucket: string, prefix: string, offset: number, limit: number) => (tree[prefix] ?? []).slice(offset, offset + limit))
    const files = await listAllFiles(list, 'couple-media', 'c1')
    expect(files).toHaveLength(151)
    expect(files).toContain('c1/u2/x.png')
    expect(files).toContain('c1/u1/f149.png')
  })

  function deleteDeps(overrides: Partial<DeleteAccountDeps> = {}): DeleteAccountDeps {
    return {
      allowedOrigins: [ORIGIN],
      authenticate: async () => ({ id: 'u1' }),
      listMemberships: async () => [{ coupleId: 'c1', coupleStatus: 'active', otherLiveMembers: 1 }],
      listStorage: vi.fn(async (_b: string, prefix: string) => (prefix === 'u1' ? [{ name: 'a.png', isFolder: false }] : [])),
      removeStorage: vi.fn().mockResolvedValue(undefined),
      deleteUser: vi.fn().mockResolvedValue(undefined),
      releaseCouples: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    }
  }

  it('requires authentication and the DELETE confirmation', async () => {
    const deps = deleteDeps()
    expect(await errorCode(await handleDeleteAccountRequest(post({ confirm: 'nope' }), deps))).toBe('INVALID_INPUT')
    expect((await handleDeleteAccountRequest(post({ confirm: 'DELETE' }), deleteDeps({ authenticate: async () => null }))).status).toBe(401)
    expect(deps.deleteUser).not.toHaveBeenCalled()
  })

  it('removes storage, deletes the user, releases the partner and returns { ok: true }', async () => {
    const deps = deleteDeps()
    const res = await handleDeleteAccountRequest(post({ confirm: 'DELETE' }), deps)
    expect(await res.json()).toEqual({ ok: true })
    expect(deps.removeStorage).toHaveBeenCalledWith('avatars', ['u1/a.png'])
    expect(deps.deleteUser).toHaveBeenCalledWith('u1')
    expect(deps.releaseCouples).toHaveBeenCalledWith(['c1'])
  })

  it('does not delete the account if storage cleanup fails, so the user can retry', async () => {
    const deps = deleteDeps({ removeStorage: vi.fn().mockRejectedValue(new Error('boom')) })
    const res = await handleDeleteAccountRequest(post({ confirm: 'DELETE' }), deps)
    expect(res.status).toBe(500)
    expect(deps.deleteUser).not.toHaveBeenCalled()
  })

  it('still reports success when only the best-effort partner release fails', async () => {
    const deps = deleteDeps({ releaseCouples: vi.fn().mockRejectedValue(new Error('nope')) })
    expect((await handleDeleteAccountRequest(post({ confirm: 'DELETE' }), deps)).status).toBe(200)
  })
})
