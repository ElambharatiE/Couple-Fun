# Architecture

## Layers

```
src/features/<module>/   UI + hooks per product area (pages, components, schemas, tests)
src/api/*.ts             the only place that talks to Supabase (typed, column lists, no embeds)
src/lib, src/hooks       supabase client factory, env, constants, dates, shared hooks
src/providers            Auth, Theme, Query, Couple context
src/routes               router, guards (RequireAuth, RequireCouple), nav model
src/components           design-system primitives, layout shell, shared widgets
src/demo                 in-browser PGlite backend + supabase-js compatible client (demo mode only)
supabase/migrations      the whole backend: schema, RPCs, RLS, storage, realtime
supabase/functions       Edge Functions (thin Deno wiring over pure, unit-tested _shared logic)
supabase/tests           DB tests running the migrations on PGlite
```

Business logic is kept out of components: pure helpers (`dates.ts`, `code.ts`, `syncCore.ts`, game scoring, schemas) have unit tests; data access is in `src/api`; components use TanStack Query hooks.

## Routing and guards

Public: `/`, `/privacy`, `/terms`, `/login`, `/signup`, `/forgot-password`, `/verify-email`. `RequireAuth` protects `/reset-password`, `/onboarding` and `/app/*`. `RequireCouple` sends users without a completed couple setup to `/onboarding`. All `/app` pages are lazy-loaded.

## Data model (48 tables, no enum types)

- **Identity and safety:** `profiles` (public fields, theme, notification preferences), `profile_private` (DOB, gender, phone, bio; visibility follows the privacy setting), `user_blocks`, `reports`, `rate_limits`, `subscriptions`.
- **Couple:** `couples` (holds the `TL-XXXXXX` code and the relationship details), `couple_members` (exactly two; partial unique index on active membership), `couple_activity`.
- **Chat and calls:** `messages`, `message_reactions`, `media`, `call_sessions`.
- **Play and rewards:** `games`, `game_questions`, `game_sessions`, `game_answers`, `challenges`, `couple_daily_challenges`, `challenge_completions`, `love_points`, `point_transactions`, `love_streaks`, `rewards`, `reward_redemptions`, `achievements`, `couple_achievements`.
- **Memories and planning:** `memories`, `memory_media`, `journal_entries`, `journal_media`, `scrapbook_pages`, `scrapbook_items`, `calendar_events`, `wishlist_items`, `wishlist_item_claims`.
- **Together:** `drawings`, `drawing_sessions`, `playlists`, `playlist_items`, `listen_sessions`, `watch_sessions`.
- **AI and notifications:** `ai_sessions`, `ai_session_statements`, `ai_solution_votes`, `ai_agreements`, `ai_usage`, `notifications`.

Spec deviations: no separate `wishlists` table (items carry `visibility`; claims are in `wishlist_item_claims`), achievements are tracked in `couple_achievements`, there is no `users` or per-type `media_*` table (`media` plus join tables), levels are stored on `love_points`, and system calendar events (anniversaries) are created by triggers.

## Security model

1. **RLS on every table.** Policies use `is_couple_member(couple_id)`-style helpers keyed on `auth.uid()`; a user reads only their own rows and their active couple's shared rows. Disconnect sets `left_at`, which freezes access.
2. **Writes that matter go through `SECURITY DEFINER` RPCs** with fixed `search_path`: joining a couple (rate-limited, returns a status object and never raises so counters commit), disconnecting, points, rewards, games, challenge completion, streaks and achievements. Clients have no direct write grant on points, transactions, levels, streaks or achievements.
3. **Column-level grants** limit what clients can insert or update (for example a message insert cannot set `read_at` or `created_at`).
4. **Points are transaction-safe:** balance changes lock the couple row, write a ledger row, enforce non-negative balances, and reward acceptance fails with `insufficient_points` rather than overdrawing. Requesting a reward spends nothing; points are deducted when the partner accepts.
5. **Predict and both-choose game answers are hidden** until the rules allow a reveal (`can_see_game_answer`).
6. **Storage is private;** policies parse the path and check membership. Uploads are restricted by MIME type and size at the bucket.
7. **Realtime channels are private** and authorized per couple on `realtime.messages`.
8. **Edge Functions** validate the JWT, check couple membership, validate input, rate-limit per user and keep secrets server-side.
9. **Account deletion** is performed by the `delete-account` function (service role), and losing a member disconnects the couple so the partner is never stuck.

## Realtime

| Feature | Mechanism |
|---|---|
| Messages, read state, reactions | `postgres_changes` filtered by `couple_id` |
| Typing indicator, online status | Presence and broadcast on private `couple:{id}[:suffix]` channels |
| Game sessions and answers, challenge completions | `postgres_changes` via `useCoupleTableSync` |
| Collaborative drawing | Broadcast strokes plus persisted drawing rows |
| Listen/Watch sync | Private broadcast channel with drift correction |
| Calls | WebRTC signalling over private broadcast; call rows via `postgres_changes` |
| Notifications | `postgres_changes` on `notifications` filtered by `user_id`, shown as toasts |

## Theming and UX

Tailwind with CSS variables for a burgundy / rose / lavender / cream / charcoal palette, light and dark themes (persisted, system default), glass surfaces, Radix primitives for accessible dialogs, tabs, switches and selects, skip link, focus rings, `aria-live` regions, loading skeletons, empty and error states on each page, and a bottom navigation bar on mobile.

## Demo backend

`src/demo` loads the real migrations into PGlite in the browser and exposes a supabase-js compatible client (auth, query builder, RPC, storage, realtime over BroadcastChannel, functions). It is code-split into lazy chunks that are only downloaded when `VITE_DEMO_MODE=true`. See [DEMO_MODE.md](./DEMO_MODE.md).
