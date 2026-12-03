# True Lover

> Your little world. Just the two of you.

True Lover is a private relationship app for exactly two people: chat and calls, games, daily challenges, Love Points and rewards, AI helpers, shared wishlists, calendar, memories, journal, scrapbook, drawing, and listen/watch together. Access is enforced in the database (PostgreSQL Row Level Security), not just in the UI.

**Stack:** React 19, TypeScript (strict), Vite, Tailwind CSS, Radix-based UI primitives, Lucide icons, React Router, TanStack Query, React Hook Form, Zod, Supabase (Postgres, Auth, Realtime, Storage, Edge Functions).

## Quickstart

Requires Node 22+ (developed on Node 26) and npm.

```powershell
npm install
```

### Option A: try it with no backend (demo mode)

Runs the real SQL migrations in an in-browser PGlite database, seeded with a connected couple. No account or credentials are needed.

```powershell
$env:VITE_DEMO_MODE='true'; npm run dev
```

Log in as `alex@demo.test` or `sam@demo.test` with password `demo-password` (phone OTP `123456`). The **DEMO** button opens a tool that switches users, re-seeds, resets data and shows the simulated email inbox. Demo mode is chosen at build time and is for development only. Details and limits: [docs/DEMO_MODE.md](docs/DEMO_MODE.md).

### Option B: run against a real Supabase project

1. Create a Supabase project and apply the schema, storage and functions: [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md).
2. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. `npm run dev`

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | `tsc -b` then production build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm run typecheck` | Strict TypeScript check, no emit |
| `npm run lint` | ESLint |
| `npm test` | Vitest: `web` project (jsdom, `src/**`) and `db` project (node, `supabase/**`) |
| `npm run gen:types` | Regenerate `src/types/database.ts` from the migrations (uses PGlite) |

## Environment variables

See [.env.example](.env.example). Frontend values (`VITE_*`) are public. Server secrets are Edge Function secrets and never reach the browser.

| Variable | Where | Required | Purpose |
|---|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | frontend | yes (non-demo) | Supabase project |
| `VITE_APP_URL` | frontend | no | Public URL for invite links and auth redirects |
| `VITE_DEMO_MODE` | frontend | no | In-browser demo backend |
| `VITE_ENABLE_PHONE_AUTH` | frontend | no | Phone OTP login tab (needs an SMS provider in Supabase Auth) |
| `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` | frontend | no | TURN relay for calls on strict NATs |
| `VITE_GIPHY_API_KEY` | frontend | no | GIF picker |
| `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | Edge Function secrets | for AI | Any OpenAI-compatible chat API |
| `ALLOWED_ORIGINS` | Edge Function secrets | recommended | CORS allow-list for the functions |

Without AI credentials the AI screens show a clear "not configured" state; nothing is fabricated. See [docs/EXTERNAL_SERVICES.md](docs/EXTERNAL_SERVICES.md).

## Documentation

- [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md): feature-by-feature status, verification results, known limitations
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): layers, data model, security model, realtime
- [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md): database, auth, storage, realtime, Edge Functions
- [docs/EXTERNAL_SERVICES.md](docs/EXTERNAL_SERVICES.md): AI, TURN, Giphy, SMS, music/video providers
- [docs/DEMO_MODE.md](docs/DEMO_MODE.md): the in-browser demo backend
- `docs/FEATURE_NOTES_*.md`: per-module implementation notes

## Testing

`npm test` runs 402 tests across 38 files, including 107 database tests that apply every migration to a real Postgres engine (PGlite) and assert RLS isolation between couples, couple connection rules, transaction-safe Love Points and reward redemption, game and challenge rules, and the hardening policies. CI (`.github/workflows/ci.yml`) runs typecheck, lint, tests and build on every push and pull request.

## Legal

The Privacy Policy and Terms pages are drafts with placeholders. Have counsel review and complete them before launch.
