# AI features: Romantic Assistant, Love Mediator, account deletion

## Architecture

```
React (src/features/assistant, src/features/mediator)
   │  supabase.functions.invoke  (user JWT)         src/api/ai.ts
   ▼
Supabase Edge Functions (Deno)  supabase/functions/
   ├─ ai-assistant/index.ts      thin Deno wiring ─┐
   ├─ ai-mediator/index.ts       thin Deno wiring ─┼─► _shared/*  pure TS, unit-tested with vitest
   └─ delete-account/index.ts    thin Deno wiring ─┘
   │  service role (server only)           │  OpenAI-compatible HTTPS
   ▼                                       ▼
Postgres (RLS, RPCs)                  AI provider
```

- `index.ts` files only read env, build Supabase clients, and call a handler from `_shared`.
  All logic (validation, prompts, parsing, safety, rate limits, error mapping, the chat client, the handlers) lives in `_shared` with injected dependencies (`fetch`, auth, DB operations), so it runs under Node/vitest.
- Plain validators are used in `_shared` (no zod) so the modules are dependency-free in both runtimes.
- Every function: CORS preflight, POST only, bearer JWT validated with `auth.getUser(token)`, uniform error envelope `{ "error": { "code", "message" } }`.

### Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `AI_NOT_CONFIGURED` | 503 | `AI_API_KEY` is missing. Nothing is ever fabricated. |
| `RATE_LIMITED` | 429 | Per-user limit hit (see below). |
| `NOT_IN_COUPLE` | 403 | Caller has no active couple. |
| `UNAUTHORIZED` | 401 | Missing or invalid JWT. |
| `INVALID_INPUT` | 400 | Validation failed. |
| `NOT_FOUND` | 404 | Session missing or belongs to another couple. |
| `STATEMENTS_PENDING` | 409 | Mediator: not both statements submitted. |
| `SESSION_CLOSED` | 409 | Mediator: closed before a summary existed. |
| `SAFETY_CONCERN` | 422 | Assistant input suggests self-harm, abuse or violence. No LLM call is made. |
| `UPSTREAM_ERROR` / `UPSTREAM_TIMEOUT` | 502 / 504 | Provider failed, timed out, or returned unusable/non-neutral output. |
| `PAYLOAD_TOO_LARGE`, `METHOD_NOT_ALLOWED`, `INTERNAL` | 413 / 405 / 500 | |

The frontend (`toAiError`) reads the envelope from the response body even on non-2xx statuses; a 404/502/503 without an envelope (function not deployed) is shown as "unavailable".

## Contracts

### `ai-assistant`
Request: `{ "kind": "<kind>", "inputs": { ... } }`

| kind | inputs (strings; `*` required) | items per response |
|---|---|---|
| `what_to_say` | `situation*`, `mood`, `tone`, `goal` | 3 × `{text, tone}` |
| `apology` | `what_happened*`, `partner_feelings`, `tone` | 3 × `{text, approach}` |
| `date_ideas` | `location`, `budget`, `mood`, `interests`, `occasion` | 5 × `{title, description, cost, duration}` |
| `gift_ideas` | `occasion`, `budget`, `interests`, `about_them` | 6 × `{title, description, price_range, why}` |
| `conversation_starter` | `depth`, `context` | 6 × `{text, theme}` |
| `surprise` | `occasion`, `budget`, `interests`, `setting` | 4 × `{title, description, how_to, cost}` |

Enums: `tone` = sweet, playful, serious, supportive, flirty, gentle; `budget` (date/surprise) = free, low, medium, high; `depth` = light, fun, deep; `setting` = home, out, either.
Response: `{ kind, items: Record<string,string>[], tips: string[], disclaimer }`.
Only what the user types is sent to the provider. The wishlist, chat and journal are never read.

### `ai-mediator`
Request: `{ "session_id": "<uuid>" }`. Response: `{ session_id, status, summary, solutions, cached }`.

- Caller must be an active member of the session's couple; both statements must exist (read with the service role, since RLS hides them until both are in).
- Idempotent: a session that is no longer `collecting` returns the stored result with `cached: true`.
- Writes `ai_sessions.summary`, `solutions` and `status = 'summarized'` with the service role, guarded by `where status = 'collecting'` (a concurrent run returns the stored result).
- `summary`: `{ version: 1, overview, perspectives: [{user_id, summary, feelings[], needs[]}], shared_ground[], conversation_prompts[], disclaimer, safety: {flagged, categories[], message?, resources?}, generated_at }`.
- `solutions`: `[{ id: 's1'..'s3', title, description }]`, which is what `vote_ai_solution` matches on and copies into `ai_agreements`.
- The model sees the two statements as "Partner A / Partner B" (no names or ids).

### `delete-account`
Request: `{ "confirm": "DELETE" }`. Response: `{ ok: true }`.
Order: purge storage (`avatars/{uid}/**`, `couple-media/{couple}/{uid}/**`; the whole `couple-media/{couple}/**` when the user is the last live member or the couple is not active) with paginated list/remove, then `auth.admin.deleteUser(uid)` (database cascades), then release the partner's membership row (see Limitations). If storage cleanup fails the account is not deleted, so the user can retry.

## Environment variables (Edge Function secrets)

| Name | Required | Default / notes |
|---|---|---|
| `AI_API_KEY` | for AI | Missing → `AI_NOT_CONFIGURED` (503). |
| `AI_BASE_URL` | no | `https://api.openai.com/v1`. Must be https (http only for localhost) and have no embedded credentials. |
| `AI_MODEL` | no | `gpt-4o-mini` |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | yes | Injected automatically by Supabase on hosted projects. |
| `ALLOWED_ORIGINS` | no | Comma-separated exact origins. If unset: `http://localhost:5173`, `:4173` (and 127.0.0.1) plus `APP_URL`. If set, it replaces the dev defaults (`APP_URL` is still added). Origins are only echoed on an exact match. |
| `APP_URL` | recommended | Your deployed web origin. |

Secrets are read only from the environment and are never logged. Private statements and prompts are never logged.

## Deploy

```bash
supabase link --project-ref <ref>
supabase secrets set AI_API_KEY=sk-... AI_MODEL=gpt-4o-mini APP_URL=https://your-app.example
# optional: AI_BASE_URL=..., ALLOWED_ORIGINS=https://your-app.example,https://www.your-app.example
supabase functions deploy ai-assistant ai-mediator delete-account
```

`supabase/config.toml` sets `verify_jwt = true` for all three functions. If your project uses asymmetric JWT signing keys and the gateway rejects tokens, deploy with `--no-verify-jwt`; the handlers still validate the token with `auth.getUser`, so security does not depend on the gateway check.
Local: `supabase functions serve --env-file supabase/.env.local` (do not commit that file).

## Swapping providers

Any OpenAI-compatible `/chat/completions` endpoint works. Set `AI_BASE_URL` (no trailing path beyond `/v1`), `AI_API_KEY`, `AI_MODEL`. Examples: Azure OpenAI-compatible gateways, OpenRouter (`https://openrouter.ai/api/v1`), Groq (`https://api.groq.com/openai/v1`), a local Ollama (`http://localhost:11434/v1`, localhost http is allowed). The client requests `response_format: json_object` and retries once without it if the provider rejects it with 400/422; output is parsed strictly either way.

## Safety design

- **Neutral by construction**: the mediator prompt forbids taking sides, blame, diagnosis and therapy language; outputs containing diagnostic labels (e.g. "narcissist", "gaslighting", "toxic") are rejected rather than shown. A disclaimer is always attached.
- **Escalation**: a conservative keyword check runs on user text before any model call. For the mediator, a hit produces a static result (no solutions, `safety.flagged`, crisis resources: 988, National Domestic Violence Hotline 1-800-799-7233, findahelpline.com) and the model is not called. The assistant returns `SAFETY_CONCERN` with the same resources.
- **Prompt-injection hygiene**: user text is length-capped, stripped of control characters, wrapped in delimiters, and declared to be data, never instructions. Model output is parsed strictly (JSON only, fixed field names, per-field length caps, item counts capped); it is never executed or used as HTML.
- **Privacy**: statements are read with the service role only after membership and both-submitted checks; the UI only shows the partner's text through the generated summary, and the votes/statements follow existing RLS. The assistant never reads partner/wishlist data.
- **Abuse limits** (via `check_rate_limit`, service role): assistant 20/hour (`ai_assistant`) and 80/day (`ai_assistant_day`); mediator summaries 6/hour (`ai_mediator`) and 12/day (`ai_mediator_day`); creating sessions is limited to 10/day in the RPC. Each call is also recorded in `ai_usage`.
- Request bodies are size-capped (8 KB assistant, 1 KB mediator), and provider error bodies are never returned to the client.

## Limitations

- Keyword safety detection has false negatives and false positives; it is a backstop, not a clinical screen. The product is not therapy and says so.
- The AI can be wrong or bland; results are suggestions only. There is no streaming.
- `index.ts` wiring files are Deno-only and are not covered by vitest or eslint; all logic they call is. Smoke-test after deploying.
- **Database issue (not changed here)**: deleting one partner's account sets the couple to `disconnected` through `couple_members_loss`, but the remaining partner's `couple_members.left_at` stays null. Because of the unique index `couple_members_one_active_per_user`, that partner then cannot `create_couple`/`join_couple`. `delete-account` works around it by setting `left_at` on the remaining live members of affected couples (best effort, logged on failure). A migration fix in the trigger would be cleaner.
- Files the partner uploaded to `couple-media/{couple}/{partnerUid}/` remain until the couple is purged (they are removed when the last member deletes their account).
- Mediator statements are submitted by RPC and stay editable until a summary is generated. Statements are sent to the configured AI provider (anonymised as Partner A/B) when the summary is generated.
- The partner's "submitted" state can't be shown before you submit yourself, because RLS hides their row until both exist.
