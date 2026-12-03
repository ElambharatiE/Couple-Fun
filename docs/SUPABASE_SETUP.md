# Supabase setup

Prerequisites: a Supabase project and the [Supabase CLI](https://supabase.com/docs/guides/cli) (`npm i -g supabase` or `npx supabase`).

## 1. Link and apply the schema

```powershell
supabase login
supabase link --project-ref <your-project-ref>
supabase db push
```

`supabase/migrations/` is the whole backend, applied in order:

| Migration | Contents |
|---|---|
| `…01_core_schema` | Tables, foreign keys, unique and check constraints, indexes, timestamps |
| `…02_helpers_and_triggers` | Membership helpers, profile and couple triggers, `updated_at`, account-loss disconnect |
| `…03_rpc` | `SECURITY DEFINER` RPCs: join/disconnect couple, points, rewards, games, challenges, streaks, achievements, data export |
| `…04_rls_policies` | Row Level Security on every table |
| `…05_grants_storage_realtime` | Column-level grants, private storage buckets and policies, realtime authorization and publication |
| `…06_seed_catalog` | Games, challenges, default rewards, achievements |
| `…07_hardening` | Column-limited inserts, game-answer reveal rules, system-event protection, more realtime tables |

## 2. Auth settings (Dashboard → Authentication)

- **URL configuration:** set *Site URL* to your deployed URL and add `http://localhost:5173/**` and your production URL under *Redirect URLs* (used by email confirmation and password reset).
- **Email:** keep *Confirm email* on. Configure custom SMTP for production (the built-in sender is rate-limited).
- **Password policy:** raise the minimum length (8+) to match the signup form.
- **Phone login (optional):** enable the Phone provider with an SMS provider, then set `VITE_ENABLE_PHONE_AUTH=true`.
- **MFA (optional):** enable TOTP in Authentication → Multi-Factor.

## 3. Storage

Migration 05 creates the buckets `couple-media` (private) and `avatars` and their policies. Paths are `couple-media/{couple_id}/{user_id}/{file}` and `avatars/{user_id}/{file}`; policies check couple membership from the path. Nothing is public: media is shown through short-lived signed URLs.

## 4. Realtime

Realtime uses `postgres_changes` on tables in the `supabase_realtime` publication (added by the migrations) plus private broadcast/presence channels named `couple:{couple_id}[:suffix]`, authorized by policies on `realtime.messages`.

In Dashboard → Realtime → Settings, **turn off "Allow public access"** so private channels are enforced.

## 5. Edge Functions

```powershell
supabase functions deploy ai-assistant
supabase functions deploy ai-mediator
supabase functions deploy delete-account
supabase secrets set AI_API_KEY=<key> AI_BASE_URL=https://api.openai.com/v1 AI_MODEL=gpt-4o-mini ALLOWED_ORIGINS=https://your-domain.example
```

All three require a valid user JWT (`verify_jwt = true`). `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically. `delete-account` is what makes account deletion remove the auth user; deploy it before enabling deletion in production. AI functions return `AI_NOT_CONFIGURED` (503) until `AI_API_KEY` is set.

## 6. Frontend

Put the project URL and anon key from Project Settings → API in `.env.local`:

```
VITE_SUPABASE_URL=https://<ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key>
VITE_APP_URL=https://your-domain.example
```

Never put the service-role key in any `VITE_*` variable.

## 7. Regenerating types

After changing a migration: `npm run gen:types` (applies the migrations to PGlite and rewrites `src/types/database.ts`).
