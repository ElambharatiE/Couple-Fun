# Demo mode

`VITE_DEMO_MODE=true` runs the whole app with **no external services**. The supabase-js client is replaced by
`createDemoClient()` (`src/demo/client.ts`), which talks to a real Postgres engine
([PGlite](https://pglite.dev), WASM) running in the browser. PGlite executes the project's actual
`supabase/migrations/*.sql`, so RLS, triggers, constraints and RPCs behave like production.

## Run

```powershell
$env:VITE_DEMO_MODE='true'; npm.cmd run dev
```

or put `VITE_DEMO_MODE=true` in `.env.local`.

First run seeds two connected users (password `demo-password`):

| User | Email |
| ---- | ----- |
| Alex | alex@demo.test |
| Sam  | sam@demo.test |

They are a couple with a few messages, a memory, a calendar event and some points. Sign in normally, or use the
demo tools.

## Demo tools

`src/demo/DemoTools.tsx` exports `DemoBadge` (floating DEMO badge) and `DemoTools` (panel). Mount `<DemoTools />` once,
only when demo mode is on and after `createDemoClient()` has run (it reads the active backend at render time).
The panel offers: switch between Alex / Sam / other accounts (no password; reloads the page), seed two more
connected users, reset demo data, and a simulated inbox (emails/SMS the app "sent").

## How it works

| Piece | File | Notes |
| ----- | ---- | ----- |
| Database | `database.ts`, `migrations.ts`, `stubs.sql.ts` | PGlite; `idb://true-lover-demo` when IndexedDB exists, otherwise in-memory (always in vitest/node). Stubs for `auth`/`storage`/realtime are shared with `supabase/tests/harness.ts`. Single connection, so every statement is queued; each runs as the current user (`set role authenticated` + `request.jwt.claim.sub`). |
| Query layer | `postgrest.ts`, `sqlBuilder.ts`, `queryExecutor.ts` | PostgREST-compatible builder -> parameterized SQL, PostgREST-style errors (`code`, `details`, `hint`). |
| Auth | `auth.ts`, `mailbox.ts`, `kv.ts` | Users in `auth.users` (migration trigger creates profiles), salted SHA-256 password hashes in a demo-only table, session in localStorage. Email is auto-confirmed. Recovery/verification links and OTP codes appear in the simulated inbox (OTP is always `123456`). |
| Realtime | `realtime.ts` | In-tab hub. `postgres_changes` come from a demo-only `demo.change_log` trigger table drained after each write, filtered (`col=eq.value`) and re-checked through RLS as the current user. Broadcast/presence are in-memory and bridged to other tabs via `BroadcastChannel`. Private channels are authorized with `is_couple_member(topic_couple_id(name))`. |
| Storage | `storage.ts`, `blobStore.ts` | Blobs in IndexedDB (memory fallback); bucket mime/size limits and storage RLS enforced by inserting into `storage.objects` as the user. Signed URLs are cached `blob:` URLs. |
| Functions | `functions.ts` | `ai-*` return an `AI_NOT_CONFIGURED` error (503) - AI output is never fabricated. `delete-account` (body `{ confirm: 'DELETE' }`) really deletes the user. |
| Seed | `seed.ts` | Runs on first start; also used by "Seed two connected users". |

Unsupported calls throw `DemoUnsupportedError` with a clear message.

## Persistence and reset

Data survives reloads. "Reset demo data" destroys the database, blobs and session and reloads (re-seeding). Only one tab
can own the IndexedDB database (`navigator.locks`); additional tabs fall back to an in-memory database.

## Limitations

- The database is per browser (and per tab if a second tab can't get the lock). A real two-device flow is not possible;
  use the Alex/Sam switcher in one tab. Only broadcast/presence (typing, drawing, call signalling, listen-along sync)
  cross tabs through `BroadcastChannel`.
- Email/SMS are simulated; no OAuth, MFA, `auth.admin`, reauthentication.
- AI features show "not configured".
- Query builder: column lists only (no embedded resources, no `->` JSON paths, no foreign-table order/limit);
  `order`/`limit` on mutations are rejected; `csv()`, `textSearch`, `explain` unsupported. `update` sets only the given
  columns; a multi-row insert with different column sets yields NULL for missing columns instead of the default.
- Storage: no `move`/`copy`/signed upload URLs; FormData/stream uploads unsupported; `getPublicUrl` for private buckets
  returns a `demo-storage://` placeholder.
- bigint values beyond 2^53 lose precision.
- Browser-only parts (IndexedDB persistence, WASM loading under Vite, `blob:` URLs, BroadcastChannel, DemoTools UI)
  are not covered by the automated tests.

## Tests

```powershell
npx.cmd vitest run src/demo          # query builder + end-to-end through the demo client (in-memory PGlite)
npx.cmd vitest run supabase/tests    # DB tests (share the stub SQL)
```
