# Feature notes: Landing, Notifications, Settings

## Files
- `src/features/landing/` — `LandingPage`, `PrivacyPage`, `TermsPage`, `NotFoundPage` (default exports), `LegalLayout.tsx` (shared legal shell + `SiteFooter`).
- `src/features/notifications/` — `NotificationsPage`, `routing.ts` (+ tests): type → route mapping, All/Unread filter, day grouping.
- `src/features/settings/` — `SettingsPage` (tabs via `?tab=` or `#hash`), `ProfileTab`, `RelationshipTab`, `PreferenceTabs` (Appearance, Privacy, Notifications), `SecurityTab`, `DataTab`, `parts.tsx` (shared UI + `useProfileMutation`), `helpers.ts` (+ tests; all pure logic).
- `src/api/settings.ts` — `gatherExportData`, `removeAvatarFile`, `deleteAccount`, `DeleteAccountUnavailableError`.

## Decisions
- **Landing**: CSS-only animation (floating hearts, glow) in a scoped `<style>`; disabled under `prefers-reduced-motion`. No images, testimonials or statistics. Signed-in users see "Open app".
- **Legal pages** are drafts, clearly flagged for counsel review, with placeholders for operator, contact, dates and AI provider.
- **Notifications** reuse `useNotifications` (realtime). Click marks read and navigates. `partner_online` is not emitted by the DB, so it is not offered as a preference.
- **Notification prefs** use exactly the keys read by `create_notification` (`notification_prefs ->> type = 'false'` suppresses). Missing key = on; turning a toggle on removes/sets true.
- **Profile**: only column-granted fields are written to `profiles`; private fields go to `profile_private`. DOB 13–120 is validated client-side with the same rule as the DB trigger, and `invalid_date_of_birth` is mapped to a friendly message.
- **Couple photo** is uploaded to `couple-media` (path begins with the couple id, as `update_couple_details` requires), then `photo_path` is patched. The previous media row is not deleted.
- **Couple QR** encodes the plain couple code (`TL-XXXXXX`).
- **Theme**: `useTheme().setTheme` plus persisted to `profiles.theme`. Syncing theme *from* the profile on app load belongs to the provider (not in this scope).
- **Push notifications are not implemented**; the UI says so and offers in-app only.
- **MFA** is configured in the Supabase dashboard; the UI says so. Supabase's client does not list sessions, so only the current session is shown. "Log out everywhere" uses `signOut('global')`.
- **Export** (JSON, generated client-side): account, profile, private profile, couple, blocked ids, messages, memories, own/shared journal entries visible to the user, own wishlist items, calendar events. Paginated; no media files, passwords or tokens.
- **Disconnect** (type `DISCONNECT`) calls `disconnect_couple`, invalidates `['couple-context']`, then navigates to `/onboarding`.
- **Delete account** (type `DELETE`) invokes the `delete-account` Edge Function (owned by another agent) and signs out locally. A missing/undeployed function (404, fetch error, no `functions` client such as the demo backend) shows a clear message.

## Unfinished / caveats
- Game-invitation notification routes to `/app/games/:slug`; not verified against the games feature's actual route.
- Replaced couple photo leaves the old media row/file in place.
- Demo backend has no `functions`, so account deletion shows "not available" there.
- Authenticated-only checks (RLS, export of real data) were not run against a live Supabase instance.

## DB observations
1. Deleting a user cascades `couple_members` but leaves the couple `active` with one member; the Edge Function should run disconnect semantics first. Shared rows with `created_by ... on delete set null` survive unattributed; avatar storage objects are not cleaned by cascade.
2. `partner_connected` notifications use a constant `dedupe_key` (`'connected'`) with a unique `(user_id, dedupe_key)`, so reconnecting after a disconnect won't notify again.
3. `partner_online` type exists but is never emitted.
4. After disconnect, RLS makes the archived data unreadable to both ex-members, so data export is only possible beforehand (the UI says so).
