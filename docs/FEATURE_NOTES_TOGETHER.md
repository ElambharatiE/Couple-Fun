# Together features: Draw, Listen, Watch

Code: `src/features/{drawing,listen,watch}`, `src/api/{drawing,listen,watch}.ts`. All realtime uses **private** channels with topic `couple:{coupleId}[:suffix]` (authorised by the `realtime.messages` policies) via `createCoupleChannel` in `src/lib/realtime.ts`.

| Feature | Channel suffix | DB table(s) | Realtime from DB |
|---|---|---|---|
| Draw | `draw` | `drawing_sessions`, `drawings`, `media` | – (broadcast + explicit reads) |
| Listen | `listen` | `playlists`, `playlist_items`, `listen_sessions` | `listen_sessions`, `playlist_items` |
| Watch (YouTube/direct) | `watch-{sessionId}` | `watch_sessions` | `watch_sessions` |
| Watch (external) | `watch-ext` | none (ephemeral) | – |

## Draw Together

- **Doc model** (`doc.ts`, `ops.ts`): `drawing_sessions.strokes` is a jsonb array of ops. Each op has an owner `u`; a client is authoritative only for its own ops.
- **Live strokes**: points are batched (~40 ms) and broadcast on `couple:{id}:draw` with stroke id + user id; the partner renders them (with their colour) until the finished stroke arrives. Smoothing, geometry, rendering and serialization are pure modules (`geometry.ts`, `render.ts`, `protocol.ts`).
- **Persistence**: debounced read → `mergeForWrite` (keep everyone else's ops from the DB, replace mine) → `UPDATE … WHERE updated_at = <value read>`; up to 6 optimistic retries. The `updated_at` trigger on `drawing_sessions` makes this a compare-and-swap, so two clients cannot overwrite each other's strokes.
- **Undo/redo** affect own strokes only (omitted from "mine", broadcast as `undo`). **Clear** uses epochs; background colour is last-writer-wins.
- **Save to gallery**: canvas → PNG blob → `uploadCoupleMedia` → `save_drawing` RPC (also creates a memory). Gallery lists `drawings` + signed URLs, download, delete, "Add to memory" (a `memories` row with `drawing_id` plus a `memory_media` row).
- **Limits**: 3 MB soft cap on the strokes document; z-order and background rely on client clocks; an undo not flushed before the tab closes is lost for late joiners; a clear can race with in-flight strokes of the older epoch; drawing needs a pointer device (mouse/touch/pen).

## Listen / Watch sync algorithm

Shared core: `listen/syncCore.ts` (pure, tested) + `listen/usePlaybackSync.ts` (hook, used by both Listen and Watch).

- **State**: `SyncState { scope, isPlaying, positionMs, updatedAtMs, updatedBy }`; `scope` is the item/session id.
- **Last-writer-wins**: `isNewer` compares `updatedAtMs`, ties broken by user id. `nextTimestamp` keeps local writes monotonic after a received state.
- **Position projection**: `targetPositionMs = positionMs + (now - receivedAt)` while playing. Remote states are anchored to the *local receive time*, so clock skew doesn't affect playback projection.
- **Publishing**: a local action commits locally, broadcasts `state`, and persists to the DB row (250 ms debounce, serialized). The partner also gets it through `postgres_changes`; duplicates are discarded by `isNewer`.
- **User action detection**: player events + seek polling; an `EchoGuard` suppresses events caused by our own commands. A pause only counts if the player was previously playing. A scope change arms a quiet window so a double "ended" can't advance twice.
- **Heartbeats** (every 5 s while playing, `{hb, state}`): the writer of the current state leads; the follower corrects when drift exceeds **2 s** (0.75 s when paused). A newer state in a heartbeat is adopted; a mismatching one triggers a rate-limited rebroadcast. `hello` on subscribe asks the partner to re-send.
- **Autoplay blocked**: if the desired state is playing but the local player isn't 2.5 s later, a "Tap to join" button appears.
- **Stale rows**: a "playing" row older than 20 s is treated as paused on load.
- **Presence**: tracks `{user_id, scope, playing}` → "partner joined", "now listening".

### Watch extras
- Host = session creator; either partner can control (LWW). `watch_sessions.status` `active` → `ended` via "End session"; history lists both.
- Reactions: emoji whitelist broadcast (`reaction`), rate-limited, animated over the video (respects reduced motion).
- Ready check + countdown (`ready-check` events, pure reducer in `readyCheck.ts`): both press "I'm ready", either starts a 5 s countdown, then "Go".
- External room: when pasting a Netflix/Prime/Disney+ link, no DB row is created; the title/link is broadcast (`ext-info`) to a partner who opened "Join a ready check".

## Provider capability matrix

| Source | Embedded | Truly synced | Notes |
|---|---|---|---|
| YouTube (Listen & Watch) | ✅ IFrame API | ✅ play/pause/seek/next, drift correction | script loaded from `https://www.youtube.com/iframe_api`; offline/failure overlay with retry |
| Direct video (`.mp4 .webm .ogv .m4v .mov`; `.m3u8` where `canPlayType` allows) | ✅ `<video>` | ✅ | server must allow hotlinking / CORS-free playback |
| Spotify / Apple Music / SoundCloud (Listen) | ❌ | ❌ link-only | "Open in <provider>" card; no playback is faked |
| Netflix / Prime / Disney+ / others (Watch) | ❌ | ❌ | ready-check + countdown only |

## Environment variables

None are required. `VITE_SPOTIFY_CLIENT_ID` is reserved for a future Spotify Web Playback SDK adapter: it would need Spotify Premium, OAuth (PKCE) to obtain a token, loading `https://sdk.scdn.co/spotify-player.js`, and a new `PlayerAdapter` (see `listen/playerAdapter.ts`) plugged into `usePlaybackSync`. Not implemented.

## Limitations

- Clock skew affects LWW tie-breaking and the initial projection (healed by heartbeats).
- Browser autoplay policy may require one tap. Fullscreen YouTube covers the reaction overlay.
- YouTube oEmbed can fail (CORS/offline) → manual title.
- SoundCloud and other providers are stored as `link` (schema CHECK).
- Ready-check and reactions are ephemeral; the partner must be on the page.

## DB issues noticed

1. `listen_sessions` and `watch_sessions` have `updated_at` but no `set_updated_at` trigger, so it never advances; the client writes it explicitly.
2. `playlist_items.provider` CHECK lacks `soundcloud` (mapped to `link`).
3. `watch_sessions.provider` only allows `youtube|direct`; external sessions can't be stored.
4. `drawings` has no client insert/update grant, so `drawings.memory_id` can't be set by the client (we create `memories.drawing_id` + `memory_media` instead). `save_drawing` already auto-creates a memory, so "Add to memory" may duplicate.
5. `playlists` is not in the realtime publication; playlist list changes only refresh on refetch.
