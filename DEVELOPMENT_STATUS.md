# Development status

Last verified run (all executed, not assumed):

| Check | Result |
|---|---|
| `npm run typecheck` (`tsc -b --noEmit`) | 0 errors |
| `npm run lint` | 0 errors, 0 warnings |
| `npm test` | 38 files, 402 tests, all passing (107 are database/RLS tests on PGlite) |
| `npm run build` | succeeds; PGlite emits Rolldown "direct eval" warnings from its own bundle and one chunk over 500 kB (the lazy-loaded demo backend) |
| Browser run in demo mode | see "Browser verification" below |

**Not verified:** nothing has been run against a hosted Supabase project (no credentials available), and the Edge Functions' Deno entry files were not executed (no Deno here). Their logic in `supabase/functions/_shared` is unit-tested. External services (AI provider, TURN, Giphy, SMS) were not exercised.

## Browser verification (demo mode, Chromium)

Verified by driving the running app:

- Landing page renders; email login for the seeded users; user switching.
- New signup with live username check, onboarding profile step, creating a couple code with QR, a second new account joining by code, the "officially connected" step, details step, and arrival on the dashboard.
- All 19 `/app/*` routes plus a game page load real data with no console or page errors.
- Chat: sending a message persists and renders.
- Rewards: request (no points spent), partner accepts (balance 20 → 10), transaction recorded, notification delivered live.
- No horizontal overflow on any `/app` route at 375 px and 1280 px.

Not browser-tested: playing a full game, calls, drawing strokes between two clients, Listen/Watch sync, voice-note recording, file uploads, light/dark visual review, the Edge Functions.

Bugs found and fixed during verification: duplicate realtime toasts (now de-duplicated by notification id); partner of a deleted account could not reconnect (trigger now clears `left_at` for remaining members); message/call inserts could forge server fields (column-limited in migration 07); game answers were over-exposed (`can_see_game_answer`); several tables missing from the realtime publication.

## Feature status

Legend: **Done** = implemented and exercised by tests and/or the browser run; **Done (needs setup)** = implemented, needs credentials to go live; **Partial** = implemented with the limitation noted.

| # | Area | Status | Notes |
|---|---|---|---|
| 1 | Authentication and accounts | Done | Email/password, verify email, forgot/reset password, logout, logout-all, delete account (via Edge Function). Phone OTP is Done (needs setup: SMS provider, `VITE_ENABLE_PHONE_AUTH`). MFA is configured in the Supabase dashboard. Listing individual sessions is not exposed by supabase-js. |
| 2 | Profiles and onboarding | Done | Avatar, DOB (13–120), gender, 3-step onboarding. Avatars are not removed on account deletion. |
| 3 | Couple code and QR connection | Done | `TL-XXXXXX`, QR, copy/share, native QR scanning where `BarcodeDetector` exists, rate-limited join. |
| 4 | Couple dashboard | Done | Partner presence, days together, points, level, streak, challenge, chat, events, On This Day. |
| 5 | Private realtime messaging | Done | Realtime inserts, typing, presence, reactions, replies, search, read receipts. With read receipts off, the sender never sees "read". |
| 6 | Media sharing and voice notes | Done | Private storage, signed URLs, MIME/size limits, voice-note recording. GIF picker needs `VITE_GIPHY_API_KEY` (pasted `https` links work without). |
| 7 | Voice and video calls | Done (needs setup) | WebRTC with realtime signalling, 1:1, both users must have the app open. TURN env vars for strict NATs. |
| 8 | Collaborative drawing | Done | Live strokes, gallery, save to memory (may duplicate the auto-created memory). |
| 9 | Listen Together | Partial | Synced YouTube; Spotify/Apple Music/SoundCloud are link-only; Spotify SDK not built. |
| 10 | Watch Together | Partial | Synced YouTube and direct video files; Netflix and similar get a ready-check only. |
| 11 | Couple Games Hub | Done | Multiple game modes, daily reward cap of 3. Known: predict-mode options like "I did / My partner did" are scored by string equality; no RPC to cancel/expire stale sessions. |
| 12 | Daily Love Challenges | Done | Both must finish; Sunday special; history. |
| 13 | Love Points and transactions | Done | RPC-only writes, ledger, non-negative balance, daily caps. Reasons `journal` and `achievement` are allowed but never awarded. |
| 14 | Reward shop and redemption | Done | Request → accept/decline/cancel → fulfil. Points are not reserved at request time, so acceptance can still fail with `insufficient_points` (the UI shows tied-up points). |
| 15 | AI Love Mediator | Done (needs setup) | Neutral, not therapy; `AI_API_KEY` etc. Keyword-based safety detection. |
| 16 | AI Romantic Assistant | Done (needs setup) | Apology Helper, Date Ideas, Gift Assistant, Conversation Starter, Surprise Generator, What to say. |
| 17 | Shared and private wishlists | Done | Visibility per item, surprise-protected claims. No "gifted" status. |
| 18 | Relationship calendar | Done | Events, reminders via notifications, anniversaries auto-created. No separate `date`/`reminder` kinds. |
| 19 | Memories and On This Day | Done | Timeline/gallery, filters, media. Deleting a memory leaves orphaned media rows/objects. |
| 20 | Shared journal | Done | Shared/private entries, moods, tags. Private entries cannot have private photos (media is couple-readable). |
| 21 | Couple scrapbook | Partial | Pages, photos, notes, stickers, drag arrangement. No resize. |
| 22 | Love streaks | Done | Grace for a single missed day; bonuses at 7/30/100. |
| 23 | Couple levels | Done | 6 levels from lifetime points. |
| 24 | Achievements | Done | Catalog with unlocks and notifications. |
| 25 | Notifications | Done | In-app list, live toasts, reminders, per-type preferences. `partner_connected` fires once per couple; `partner_online` is never emitted. |
| 26 | Privacy and security settings | Done | Profile visibility, read receipts, typing, blocks, data export (before disconnecting), disconnect with safeguards, deletion. |
| 27 | Responsive landing page | Done | Marketing, privacy section, CTAs. Privacy and Terms are drafts needing legal review. |
| 28 | Navigation, empty/loading/error states | Done | Guarded routes, lazy pages, skeletons, empty states, error boundary, 404. |

## Known limitations

- Realtime DELETE events cannot be filtered by column, so deletions are applied via refetch.
- A block is revealed to the blocked user by a `blocked` error with a vague UI message.
- `watch_sessions.provider` allows only `youtube` and `direct`; SoundCloud items are stored as `link`.
- `MOODS` in `lib/constants` differs from the journal's own `journal/moods.ts` (the journal module is authoritative).
- Data export is only available while connected; access to couple data is frozen after disconnecting.
- Theme is applied from local storage and is not re-synced from `profiles.theme` on load.
- Demo backend: AI functions return `AI_NOT_CONFIGURED`; email and SMS go to the simulated inbox.
- The PGlite demo build is large; it is code-split and only downloaded when `VITE_DEMO_MODE=true`.

## Next steps for a production launch

1. Apply the migrations to a Supabase project, deploy the three Edge Functions and set secrets ([docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md)).
2. Run the two-account flow against the hosted project (signup, connect, chat, games, rewards) and test calls across two networks with TURN configured.
3. Have counsel finalize the Privacy Policy and Terms.
4. Add end-to-end browser tests (Playwright) for the flows verified manually above.
