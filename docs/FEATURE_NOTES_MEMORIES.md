# Feature notes: Memories, Calendar, Journal, Scrapbook, Wishlist

## What's here

| Feature | Route | Code |
| --- | --- | --- |
| Memories | `/app/memories` | `src/features/memories`, `src/api/memories.ts` |
| Calendar | `/app/calendar` | `src/features/calendar`, `src/api/calendar.ts` |
| Journal | `/app/journal` | `src/features/journal`, `src/api/journal.ts` |
| Scrapbook | `/app/scrapbook` | `src/features/scrapbook`, `src/api/scrapbook.ts` |
| Wishlist | `/app/wishlist` | `src/features/wishlist`, `src/api/wishlist.ts` |

Reusable exports for other features:

- `useOnThisDay()`, `useRecentMemories(limit)` — `features/memories/hooks.ts`
- `useUpcomingEvents(limit)` (recurrence-expanded occurrences with `daysUntil`) — `features/calendar/hooks.ts`
- `useTableChanges(coupleId, tables, onChange)` — debounced `postgres_changes` subscription on a uniquely named channel
- `SignedMedia` — signed-URL image/video renderer with loading/error states
- `features/calendar/dates.ts` — timezone-safe `yyyy-MM-dd` helpers (`todayInTimezone`, `addDays`, `diffDays`, …)

Pure logic lives in `dates.ts`, `recurrence.ts`, `memories/logic.ts`, `journal/logic.ts`, `scrapbook/logic.ts` and
`wishlist/logic.ts`, each with a `*.test.ts`.

## Behaviour notes

- **Dates** are plain `yyyy-MM-dd` strings; no `new Date('yyyy-MM-dd')` anywhere. "Today" uses the couple's timezone.
- **Yearly recurrence**: Feb 29 events occur on Feb 28 in common years and Feb 29 in leap years. Events dated in the future start recurring from their date.
- **System events** (`system_key` set: relationship start, anniversary) are read-only in the UI and managed from Settings.
- **Memories**: delete is only offered to the creator (RLS). Points (+10) are awarded server-side; the UI never promises them.
- **Journal**: default visibility is *private*. The partner's private entries are never requested or rendered
  (RLS plus a client-side guard).
- **Wishlist**: claims are fetched but filtered again client-side. While `couples.surprise_gifts` is on, the owner never sees
  claim state on their own items (no badge, no count). Owners can't tell a claim exists.
- **Scrapbook**: the canvas is square; x/y are percentages of it. Drag works with mouse, touch and pen (pointer events);
  arrow keys nudge the selected item (Shift = 5%). Edits are optimistic and persisted on pointer release.

## Limitations

- **Scrapbook items can't be resized**: the table has no width/height column, so each kind has a fixed size.
  Position, rotation (±45°) and stacking order are persisted.
- **PNG export** draws the page with canvas 2D. It depends on the storage host allowing cross-origin image reads; if not, an
  error toast is shown and nothing is downloaded. Emoji/fonts depend on the system fonts of the exporting device.
- **Realtime**: several tables aren't in the `supabase_realtime` publication (see below), so these screens also poll
  (scrapbook 6 s, journal 30 s, memories/calendar/wishlist 60 s).
- **Journal photos** are only allowed on *shared* entries. Saving an entry as private detaches its photos.
- **Deleting a memory/journal entry** leaves its `media` rows and storage objects behind (clients can't safely tell whether other
  features still reference them).
- Journal moods use the DB words (`happy`, `loved`, …) mapped to emoji in `journal/moods.ts`; `MOODS` in `@/lib/constants` is just an
  emoji list and doesn't match the CHECK constraint.
- Calendar event kinds are the schema's kinds (`anniversary`, `birthday`, `trip`, `special`, `custom`, …). There are no `date` or
  `reminder` kinds in the schema.
- Wishlist has no "received/gifted" column for the owner; purchased state is the claimer's `planning` → `purchased` status.
  Image URLs must be `https://` links (no upload).

## Database observations

1. `calendar_events`, `journal_entries`, `journal_media`, `memory_media`, `scrapbook_pages`, `scrapbook_items` and `drawings` are not in
   the `supabase_realtime` publication, so `postgres_changes` never fires for them. Only `memories`, `wishlist_items` and
   `wishlist_item_claims` are published.
2. `calendar_update` RLS lets members edit system events (including `event_date`, `kind`, `system_key`), which can desync them
   from `couples` dates. The UI blocks it and API updates add `system_key is null`; the policy should too.
3. `media` rows and storage objects are readable by the whole couple, so a "private" journal photo can't truly be private.
4. Deleting memories / journal entries doesn't clean up media.
5. The memory insert trigger awards points before `memory_media` rows exist; the partner can briefly see a memory without media.
6. `scrapbook_items` has no size columns (see limitations).
