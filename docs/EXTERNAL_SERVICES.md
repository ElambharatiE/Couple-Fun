# External services

Every integration below degrades gracefully when it is not configured: the UI shows what is missing and links here. No response is ever faked.

| Feature | Service | Configuration | Without it |
|---|---|---|---|
| AI Love Mediator, Apology Helper, Date Ideas, Gift Assistant, Conversation Starter, Surprise Generator | Any OpenAI-compatible chat API (OpenAI, Azure OpenAI, OpenRouter, a local gateway) | Edge Function secrets `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`, `ALLOWED_ORIGINS` | "AI isn't set up yet" state (`AI_NOT_CONFIGURED`, HTTP 503) |
| Voice and video calls | Browser WebRTC with Supabase Realtime signalling; public STUN | Optional TURN: `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` (Twilio Network Traversal, Metered, coturn) | Works on most networks; may fail behind strict NATs |
| GIFs in chat | GIPHY | `VITE_GIPHY_API_KEY` | Picker explains it needs a key; pasted `https` GIF links still work |
| Phone OTP login | SMS provider via Supabase Auth (Twilio, MessageBird, …) | Enable Phone in Supabase Auth, then `VITE_ENABLE_PHONE_AUTH=true` | Phone tab hidden |
| Transactional email | SMTP provider in Supabase Auth | Dashboard → Authentication → SMTP | Built-in sender, heavily rate-limited |
| Listen Together | YouTube IFrame API | None | Fully synced playback for YouTube links |
| Watch Together | YouTube IFrame API, direct video file URLs | None | Fully synced for YouTube and direct files |

## What is and is not synced

- **Synced playback:** YouTube (Listen and Watch) and direct `mp4`/`webm` URLs (Watch). Play, pause and seek are broadcast over a private realtime channel; a drift correction runs on the client.
- **Link-only:** Spotify, Apple Music and SoundCloud are stored in playlists as links. Their SDKs need per-user premium accounts and app registration, which is not built.
- **Ready-check only:** Netflix and similar streaming services cannot be embedded or controlled. The app offers a ready-check ("press play on three") over broadcast.

## AI safety design

- Keys live only in Edge Function secrets; the browser calls `supabase.functions.invoke`.
- The Love Mediator is a neutral facilitator and says so in the UI and prompts; it is not therapy. Output that is not neutral is rejected.
- Keyword safety detection (self-harm, abuse, violence) short-circuits with support guidance and makes no LLM call. This is a basic safeguard, not a clinical tool.
- Per-user rate limits apply; only text the user submits is sent to the provider. Chat, journal and wishlist data are never read by the AI functions.
