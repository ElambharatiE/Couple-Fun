# Chat & Calls

## Chat (`src/features/chat`, `src/api/chat.ts`)

**Data flow.** `useChat()` (hooks.ts) keeps one TanStack Query cache per couple, `['messages', coupleId]`, holding `{ messages, reactions, hasMore }`. All reads and writes go through `src/api/chat.ts`; the pure merge, dedupe, grouping and reconcile logic lives in `messageLogic.ts` and is unit-tested.

- **Pagination:** 50 per page, keyset on `created_at` (`fetchMessagePage(coupleId, before)`). Older pages are prepended and scroll position is preserved.
- **Optimistic send:** the client generates the message UUID and uses it as the real `id`. The temp row is reconciled with the server row, and the realtime echo is deduped by id. A failed send keeps the bubble with retry/discard and is auto-retried when the browser comes back online. A duplicate-key error on retry counts as success.
- **Realtime:** one refcounted channel per couple listens to `messages` INSERT/UPDATE, `message_reactions` INSERT/DELETE and `couple_members` UPDATE. On (re)subscribe, tab-visible and `online` events the first page is refetched, so missed events are healed.
- **Read state:** `mark_messages_read()` runs while the chat is visible and focused. The DB decides receipts: `read_at` is only set when the *reader's* `profiles.read_receipts` is true, so with receipts off the sender never sees "read". The unread badge (`useUnreadCount`) therefore also uses `couple_members.last_read_at`.
- **Edit/delete:** the client may only update `body`/`deleted_at` (column grants). Deletes are soft, and a trigger clears body/media.
- **Media:** images/video via `validateMediaFile` + `uploadCoupleMedia`; voice notes (≤5 min) and video notes (≤60 s) use `MediaRecorder`. The mime is picked from what the browser supports (webm → mp4 → ogg). Rendering uses `useSignedUrl('couple-media', path)`.
- **GIFs:** with `VITE_GIPHY_API_KEY` set, Giphy search/trending is used. Without it, an `IntegrationUnavailable` notice is shown and a pasted direct `https://` link to a `.gif`/`.webp` is still accepted (the DB only requires `https://`).
- **Blocks:** if *you* blocked your partner the composer is replaced by a notice with an Unblock button, and calls are disabled. If the partner blocked you, the DB rejects the insert (`blocked`). `user_blocks` is not readable by the blocked side, so the UI only shows a vague "can't be delivered" error.

Exports for other modules (`src/features/chat/hooks.ts`): `useUnreadCount()`, `useLastMessage()` (`{ message, preview, fromMe, … }`), `chatKey`, `useChat`.

## Calls (`src/features/calls`, `src/api/calls.ts`)

1:1 WebRTC voice/video. Signaling uses a private broadcast channel `couple:{coupleId}:call` (RLS-authorized by topic prefix). Lifecycle is persisted in `call_sessions`.

| Module | Role |
| --- | --- |
| `callMachine.ts` | Pure state machine (`idle → outgoing/incoming → connecting → connected ⇄ reconnecting → ended`), end reasons, timeouts, glare rule |
| `iceConfig.ts` | Pure ICE config: Google STUN by default, TURN only if URL + username + credential are all set |
| `signaling.ts` | zod-validated broadcast messages (`accept`, `offer`, `answer`, `ice`, `hangup`, `decline`, `media`); rejects messages not from the partner or for another call |
| `callCore.ts` | `createCallController(deps)`, framework-agnostic with injected `RTCPeerConnection`/`getUserMedia`/API (tested with fakes) |
| `callController.ts` | App singleton + `startCall`, `acceptCall`, `declineCall`, `hangUp`, `toggleMute`, `toggleCamera` |
| `useCallState.ts` | `useSyncExternalStore` hook over the snapshot |
| `CallHost.tsx` | Named export `CallHost` (mounted in AppShell): transport wiring, incoming dialog, in-call overlay |

Protocol: the caller gets mic/camera first (a permission error never rings the partner), inserts a `ringing` row, and the callee is notified via `postgres_changes` (or a lookup on mount for a ring ≤45 s old). The callee gets media, performs a guarded `ringing → active` update (loser of a multi-tab race drops silently) and broadcasts `accept`. The caller then sends the offer, the callee answers, and ICE candidates are buffered until the remote description is set. The UI only shows "connected" (and starts the timer) when the peer connection reports `connected`. Unanswered calls end as `missed` after 45 s and the caller posts a "Missed … call" system message (which also triggers the partner's notification). `declined`/`ended` are set via guarded updates. A `disconnected` state gets 15 s to recover (reconnecting), and `failed` ends the call. Simultaneous calls are resolved by the lowest call id.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `VITE_GIPHY_API_KEY` | Enables Giphy search in the GIF picker |
| `VITE_TURN_URL` | TURN server URL(s), e.g. `turn:turn.example.com:3478` (comma-separated list allowed) |
| `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL` | TURN credentials (all three are required for TURN to be used) |

## Limitations

- **Without TURN, calls across symmetric/strict NATs or corporate networks can fail.** The call screen shows a one-line hint, and the call ends with "Couldn't connect" instead of pretending to be connected. Static TURN credentials in a `VITE_*` variable are visible to the browser, so use a low-privilege/short-lived account.
- 1:1 only, one call at a time. There is no push notification for a ring, so the app must be open to receive calls.
- `MediaRecorder` support varies; unsupported browsers see an explanation instead of the recorder.
- Realtime `DELETE` events cannot be filtered server-side, so reaction removals made while the tab is offline are only picked up by the catch-up refetch.
