# Play features — architecture notes & limitations

Covers Games, Daily Challenges, Points, Rewards and Achievements
(`src/features/{games,challenges,points,rewards,achievements}` and the matching `src/api/*.ts`).

## Architecture

- **Pure logic first.** All rules that can be tested without React live in plain modules with vitest suites:
  `games/gameLogic.ts` (round/turn state machine, reveal rules, completion, scoring helpers),
  `challenges/challengeLogic.ts`, `points/pointsLogic.ts` (reason labels, filters, earn rules), `points/timezone.ts`
  (couple-timezone date + countdown), `rewards/rewardLogic.ts` (who may do what, form validation, error copy),
  `achievements/achievementLogic.ts` (progress hints, fresh-unlock detection).
- **API layer** (`src/api/*.ts`) only wraps Supabase calls/RPCs and returns typed rows; no UI concerns.
- **Realtime** goes through `points/useCoupleTableSync` — a `postgres_changes` subscription filtered on `couple_id` that
  invalidates TanStack Query keys. Every call gets its own channel name so several components can mount it.
- **Games.** Per-round state is *derived* from `game_answers` rows (`computeRound`) — nothing is stored client-side.
  `useGameSession` combines session + questions + answers queries, realtime on `game_sessions`/`game_answers`,
  a per-session broadcast channel (`couple:{id}:game:{session}`, event `answered`) and light polling while active.
  `GamePlayPage` pins the viewed round so a reveal stays on screen until the player taps Next, submits through
  `submit_game_answer`, and calls `complete_game_session` (idempotent) once nothing is left for the viewer.
- **Challenges.** `useDailyChallenge()` (exported from `challenges/hooks.ts`) returns today's challenge, both
  partners' completion status and a `complete(note)` action; it is shared with the dashboard. "Today" is computed in the
  couple's timezone and re-evaluated every 20 s so the page rolls over at midnight.
- **Points.** Balance/level come from `useCouple()`; the ledger is an infinite query keyed
  `['point-transactions', coupleId, filter]` (prefix is invalidated by `CoupleProvider` on `love_points` changes).
- **Rewards.** Every state change goes through RPCs (`request_reward`, `respond_redemption`, `complete_redemption`,
  `cancel_redemption`); `actionFor()` mirrors the server permissions so the UI only offers valid actions. Spending
  confirmations use `ConfirmDialog`. Rewards themselves are edited with direct table writes (allowed by RLS).
- **Achievements.** Catalog ⟕ `couple_achievements`; progress hints come from a few bounded count queries.

## Exports others can use

- `@/features/challenges/hooks`: `useDailyChallenge`, `useCoupleToday`, `useCountdown`, `useChallengeHistory`
- `@/features/points/hooks`: `useStreakSummary`
- `@/features/points/useCoupleTableSync`: `useCoupleTableSync`
- `@/features/points/pointsLogic`: `reasonInfo`, `formatSigned`, `WAYS_TO_EARN`
- `@/features/points/timezone`: `dateInTimezone`, `msUntilNextDay`, `formatCountdown`

## Limitations / known issues

1. **Prompt games are opaque to the non-answering partner.** The `game_answers` RLS (`has_participated`) hides a row
   from anyone who has no row in that round; in `prompt` mode only the answerer ever writes, so the partner can never
   see the response or round progress. The UI therefore counts progress on the viewer's own rounds only, and
   `complete_game_session` may answer `game_not_finished` for the first finisher — the page retries every 6 s and also
   picks up completion from realtime/polling.
2. **Predict guesser can't see whether the answer exists.** Same RLS cause. We broadcast an `answered` signal from the
   answerer, and fall back to the `answer_not_ready` error ("waiting for your partner") if a guess is attempted early.
3. **Perspective-dependent options.** Predict questions such as "Who said I love you first?" (`I did` / `My partner
   did`) are auto-scored by string equality, which is semantically wrong because "I" differs per player.
4. **Not in the realtime publication:** `couple_achievements`, `rewards`, `couple_activity`. Achievements refetch on
   related table changes, notification inserts and a 30 s poll; the shop polls every 30 s and on window focus.
5. **No RPC to cancel/expire stale active game sessions**; abandoned sessions stay "active" and can be resumed.
6. `submit_game_answer` validates option values *before* role/turn checks, so a wrong option on someone else's turn
   returns `invalid_option` rather than `not_your_turn`.
7. Point reasons `journal` and `achievement` are allowed by the CHECK constraint but never awarded by the SQL.
8. The midnight countdown uses `Intl` timezone offsets; around DST transitions it can be off by up to an hour until the
   next tick corrects it.
9. Points are *not* reserved when a reward is requested; the balance is re-checked on accept, which can fail with
   `insufficient_points` if points were spent in between.
