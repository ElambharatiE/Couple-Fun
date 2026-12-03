-- True Lover — core relational schema.
-- Every table lives in the `public` schema and is protected by Row Level Security
-- (policies in 20260101000003_rls_policies.sql). Business rules that touch points,
-- rewards, games, or couple membership are enforced by SECURITY DEFINER functions
-- (20260101000002_functions.sql); clients never write those tables directly.

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (public part) and profile_private (sensitive, privacy-controlled)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9_.]{3,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  avatar_path text,
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  show_online_status boolean not null default true,
  read_receipts boolean not null default true,
  profile_visibility text not null default 'partner_basic'
    check (profile_visibility in ('partner_basic', 'partner_full')),
  media_auto_download boolean not null default true,
  notification_prefs jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz,
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_username_key on public.profiles (lower(username));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create table public.profile_private (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  phone text check (phone is null or phone ~ '^\+?[0-9 ()-]{6,20}$'),
  date_of_birth date,
  gender text check (char_length(gender) <= 40),
  relationship_info text check (char_length(relationship_info) <= 280),
  updated_at timestamptz not null default now()
);
create trigger profile_private_updated_at before update on public.profile_private
  for each row execute function public.set_updated_at();

create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('harassment', 'abuse', 'inappropriate_content', 'spam', 'other')),
  details text check (char_length(details) <= 1000),
  status text not null default 'open' check (status in ('open', 'reviewed', 'closed')),
  created_at timestamptz not null default now()
);

create table public.rate_limits (
  user_id uuid not null references public.profiles (id) on delete cascade,
  bucket text not null,
  window_start timestamptz not null default now(),
  hits integer not null default 0,
  primary key (user_id, bucket)
);

-- ---------------------------------------------------------------------------
-- Couples
-- ---------------------------------------------------------------------------
create table public.couples (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^TL-[A-HJ-NP-Z2-9]{6}$'),
  status text not null default 'pending' check (status in ('pending', 'active', 'disconnected')),
  nickname text check (char_length(nickname) <= 60),
  relationship_start_date date,
  anniversary_date date,
  photo_path text,
  timezone text not null default 'UTC',
  surprise_gifts boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  connected_at timestamptz,
  disconnected_at timestamptz,
  setup_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger couples_updated_at before update on public.couples
  for each row execute function public.set_updated_at();

create table public.couple_members (
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('creator', 'member')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  last_read_at timestamptz,
  primary key (couple_id, user_id)
);
-- A user may belong to at most one live couple.
create unique index couple_members_one_active_per_user on public.couple_members (user_id) where left_at is null;
create index couple_members_user_idx on public.couple_members (user_id);

create table public.love_points (
  couple_id uuid primary key references public.couples (id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  lifetime_earned integer not null default 0 check (lifetime_earned >= 0),
  level smallint not null default 1 check (level between 1 and 6),
  updated_at timestamptz not null default now()
);

create table public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  amount integer not null check (amount <> 0),
  reason text not null check (reason in (
    'daily_challenge', 'special_challenge', 'game', 'quiz', 'memory', 'journal',
    'mediator_agreement', 'reward_redemption', 'streak_bonus', 'achievement')),
  ref_type text,
  ref_id uuid,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (couple_id, idempotency_key)
);
create index point_transactions_couple_idx on public.point_transactions (couple_id, created_at desc);

create table public.love_streaks (
  couple_id uuid primary key references public.couples (id) on delete cascade,
  current_streak integer not null default 0,
  longest_streak integer not null default 0,
  last_activity_date date,
  updated_at timestamptz not null default now()
);

create table public.couple_activity (
  couple_id uuid not null references public.couples (id) on delete cascade,
  activity_date date not null,
  kind text not null check (kind in ('challenge', 'message', 'game', 'memory', 'journal', 'mediator', 'drawing')),
  created_at timestamptz not null default now(),
  primary key (couple_id, activity_date, kind)
);

-- ---------------------------------------------------------------------------
-- Media + chat
-- ---------------------------------------------------------------------------
create table public.media (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  uploader_id uuid references public.profiles (id) on delete set null,
  bucket text not null default 'couple-media' check (bucket = 'couple-media'),
  path text not null unique,
  mime_type text not null check (mime_type in (
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm', 'video/quicktime',
    'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  kind text not null check (kind in ('image', 'video', 'audio')),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  width integer,
  height integer,
  created_at timestamptz not null default now(),
  check (path like couple_id::text || '/%')
);
create index media_couple_idx on public.media (couple_id, created_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'text'
    check (kind in ('text', 'image', 'video', 'gif', 'voice', 'video_note', 'system')),
  body text check (char_length(body) <= 4000),
  media_id uuid references public.media (id) on delete set null,
  gif_url text check (gif_url is null or gif_url ~ '^https://'),
  reply_to_id uuid references public.messages (id) on delete set null,
  edited_at timestamptz,
  deleted_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind <> 'text' or char_length(btrim(coalesce(body, ''))) > 0 or deleted_at is not null),
  check (kind <> 'gif' or gif_url is not null)
);
create index messages_couple_created_idx on public.messages (couple_id, created_at desc);
create index messages_unread_idx on public.messages (couple_id, sender_id) where read_at is null;

create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

-- ---------------------------------------------------------------------------
-- Games
-- ---------------------------------------------------------------------------
create table public.games (
  slug text primary key,
  title text not null,
  description text not null,
  mode text not null check (mode in ('predict', 'both_choose', 'prompt')),
  rounds smallint not null check (rounds between 1 and 20),
  icon text not null default 'gamepad-2',
  sort_order smallint not null default 0
);

create table public.game_questions (
  id uuid primary key default gen_random_uuid(),
  game_slug text not null references public.games (slug) on delete cascade,
  prompt text not null check (char_length(prompt) between 3 and 300),
  options jsonb check (options is null or (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6)),
  category text
);
create index game_questions_slug_idx on public.game_questions (game_slug);

create table public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  game_slug text not null references public.games (slug),
  created_by uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  question_ids uuid[] not null,
  total_rounds smallint not null,
  correct_count smallint not null default 0,
  matched_count smallint not null default 0,
  points_awarded integer not null default 0,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index game_sessions_couple_idx on public.game_sessions (couple_id, created_at desc);

create table public.game_answers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.game_sessions (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  round_index smallint not null check (round_index >= 0),
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('answer', 'guess', 'choice', 'judge')),
  value text not null check (char_length(value) between 1 and 500),
  is_correct boolean,
  created_at timestamptz not null default now(),
  unique (session_id, round_index, user_id, role)
);
create index game_answers_session_idx on public.game_answers (session_id, round_index);

-- ---------------------------------------------------------------------------
-- Daily challenges
-- ---------------------------------------------------------------------------
create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  prompt text not null,
  category text not null,
  points smallint not null default 10 check (points > 0),
  is_special boolean not null default false
);

create table public.couple_daily_challenges (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  challenge_id uuid not null references public.challenges (id),
  challenge_date date not null,
  created_at timestamptz not null default now(),
  unique (couple_id, challenge_date)
);

create table public.challenge_completions (
  id uuid primary key default gen_random_uuid(),
  daily_challenge_id uuid not null references public.couple_daily_challenges (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  note text check (char_length(note) <= 1000),
  completed_at timestamptz not null default now(),
  unique (daily_challenge_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Rewards
-- ---------------------------------------------------------------------------
create table public.rewards (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 500),
  points_required integer not null check (points_required between 1 and 100000),
  image_url text check (image_url is null or image_url ~ '^https://'),
  created_by uuid references public.profiles (id) on delete set null,
  is_active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rewards_couple_idx on public.rewards (couple_id);
create trigger rewards_updated_at before update on public.rewards
  for each row execute function public.set_updated_at();

create table public.reward_redemptions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  reward_id uuid references public.rewards (id) on delete set null,
  reward_name text not null,
  points_cost integer not null check (points_cost > 0),
  requested_by uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'requested'
    check (status in ('requested', 'accepted', 'declined', 'completed', 'cancelled')),
  responded_by uuid references public.profiles (id) on delete set null,
  responded_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index reward_redemptions_couple_idx on public.reward_redemptions (couple_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Wishlist
-- ---------------------------------------------------------------------------
create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  image_url text check (image_url is null or image_url ~ '^https://'),
  link_url text check (link_url is null or link_url ~ '^https?://'),
  price numeric(12, 2) check (price is null or price >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  priority smallint not null default 2 check (priority between 1 and 3),
  notes text check (char_length(notes) <= 500),
  occasion text not null default 'just_because'
    check (occasion in ('birthday', 'anniversary', 'valentines', 'just_because', 'christmas', 'personal')),
  visibility text not null default 'shared' check (visibility in ('shared', 'private')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index wishlist_items_couple_idx on public.wishlist_items (couple_id, owner_id);
create trigger wishlist_items_updated_at before update on public.wishlist_items
  for each row execute function public.set_updated_at();

-- Purchase status lives in a separate table so that, for surprise gifts, the owner can
-- be denied access to it by RLS (not merely hidden by the UI).
create table public.wishlist_item_claims (
  item_id uuid primary key references public.wishlist_items (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  claimed_by uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'planning' check (status in ('planning', 'purchased')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger wishlist_item_claims_updated_at before update on public.wishlist_item_claims
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Memories, calendar, journal
-- ---------------------------------------------------------------------------
create table public.drawings (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  title text not null default 'Our drawing' check (char_length(title) <= 80),
  media_id uuid references public.media (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  memory_id uuid,
  created_at timestamptz not null default now()
);
create index drawings_couple_idx on public.drawings (couple_id, created_at desc);

create table public.memories (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  memory_date date not null,
  description text check (char_length(description) <= 5000),
  location text check (char_length(location) <= 120),
  kind text not null default 'special' check (kind in (
    'first_meeting', 'first_date', 'first_kiss', 'relationship_start', 'anniversary',
    'birthday', 'trip', 'special', 'custom')),
  tagged_user_ids uuid[] not null default '{}',
  drawing_id uuid references public.drawings (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memories_couple_date_idx on public.memories (couple_id, memory_date desc);
create trigger memories_updated_at before update on public.memories
  for each row execute function public.set_updated_at();
alter table public.drawings
  add constraint drawings_memory_fk foreign key (memory_id) references public.memories (id) on delete set null;

create table public.memory_media (
  memory_id uuid not null references public.memories (id) on delete cascade,
  media_id uuid not null references public.media (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  position smallint not null default 0,
  primary key (memory_id, media_id)
);

create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  event_date date not null,
  kind text not null default 'custom' check (kind in (
    'first_meeting', 'first_date', 'first_kiss', 'relationship_start', 'anniversary',
    'birthday', 'trip', 'special', 'custom')),
  description text check (char_length(description) <= 1000),
  location text check (char_length(location) <= 120),
  recurs_yearly boolean not null default false,
  remind_days_before smallint not null default 3 check (remind_days_before between 0 and 60),
  system_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (couple_id, system_key)
);
create index calendar_events_couple_idx on public.calendar_events (couple_id, event_date);
create trigger calendar_events_updated_at before update on public.calendar_events
  for each row execute function public.set_updated_at();

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  title text check (char_length(title) <= 120),
  body text not null check (char_length(body) between 1 and 10000),
  mood text check (mood in ('happy', 'loved', 'grateful', 'excited', 'calm', 'sad', 'anxious', 'angry', 'tired')),
  entry_date date not null default current_date,
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  visibility text not null default 'shared' check (visibility in ('shared', 'private')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index journal_entries_couple_idx on public.journal_entries (couple_id, entry_date desc);
create trigger journal_entries_updated_at before update on public.journal_entries
  for each row execute function public.set_updated_at();

create table public.journal_media (
  journal_id uuid not null references public.journal_entries (id) on delete cascade,
  media_id uuid not null references public.media (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  primary key (journal_id, media_id)
);

-- ---------------------------------------------------------------------------
-- Drawing sessions, scrapbook
-- ---------------------------------------------------------------------------
create table public.drawing_sessions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  title text not null default 'Our drawing' check (char_length(title) <= 80),
  strokes jsonb not null default '[]'::jsonb check (jsonb_typeof(strokes) = 'array'),
  status text not null default 'active' check (status in ('active', 'saved', 'discarded')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index drawing_sessions_couple_idx on public.drawing_sessions (couple_id, updated_at desc);
create trigger drawing_sessions_updated_at before update on public.drawing_sessions
  for each row execute function public.set_updated_at();

create table public.scrapbook_pages (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  theme text not null default 'rose' check (theme in ('rose', 'lavender', 'cream', 'burgundy')),
  position integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.scrapbook_items (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.scrapbook_pages (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  kind text not null check (kind in ('photo', 'quote', 'message', 'sticker', 'drawing', 'memory')),
  content text check (char_length(content) <= 1000),
  media_id uuid references public.media (id) on delete set null,
  memory_id uuid references public.memories (id) on delete set null,
  drawing_id uuid references public.drawings (id) on delete set null,
  x real not null default 10 check (x between 0 and 100),
  y real not null default 10 check (y between 0 and 100),
  rotation real not null default 0 check (rotation between -45 and 45),
  z_index integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index scrapbook_items_page_idx on public.scrapbook_items (page_id);

-- ---------------------------------------------------------------------------
-- Listen / Watch together, calls
-- ---------------------------------------------------------------------------
create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.playlist_items (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  artist text check (char_length(artist) <= 160),
  provider text not null default 'youtube' check (provider in ('youtube', 'spotify', 'apple_music', 'link')),
  external_url text not null check (external_url ~ '^https://'),
  external_id text,
  position integer not null default 0,
  added_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index playlist_items_playlist_idx on public.playlist_items (playlist_id, position);

create table public.listen_sessions (
  couple_id uuid primary key references public.couples (id) on delete cascade,
  playlist_id uuid references public.playlists (id) on delete set null,
  current_item_id uuid references public.playlist_items (id) on delete set null,
  is_playing boolean not null default false,
  position_ms integer not null default 0 check (position_ms >= 0),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.watch_sessions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  provider text not null check (provider in ('youtube', 'direct')),
  source_url text not null check (source_url ~ '^https://'),
  is_playing boolean not null default false,
  position_seconds real not null default 0 check (position_seconds >= 0),
  status text not null default 'active' check (status in ('active', 'ended')),
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index watch_sessions_couple_idx on public.watch_sessions (couple_id, created_at desc);

create table public.call_sessions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  kind text not null check (kind in ('audio', 'video')),
  initiated_by uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'ringing' check (status in ('ringing', 'active', 'ended', 'declined', 'missed')),
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
create index call_sessions_couple_idx on public.call_sessions (couple_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Notifications, achievements
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  couple_id uuid references public.couples (id) on delete cascade,
  type text not null check (type in (
    'new_message', 'partner_online', 'new_challenge', 'challenge_completed', 'reward_request',
    'reward_update', 'wishlist_update', 'upcoming_anniversary', 'memory_reminder',
    'game_invitation', 'ai_agreement', 'achievement', 'partner_connected', 'system')),
  title text not null,
  body text,
  data jsonb not null default '{}'::jsonb,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.achievements (
  slug text primary key,
  title text not null,
  description text not null,
  icon text not null default 'award',
  sort_order smallint not null default 0
);

create table public.couple_achievements (
  couple_id uuid not null references public.couples (id) on delete cascade,
  achievement_slug text not null references public.achievements (slug),
  unlocked_at timestamptz not null default now(),
  primary key (couple_id, achievement_slug)
);

-- ---------------------------------------------------------------------------
-- AI: Love Mediator sessions
-- ---------------------------------------------------------------------------
create table public.ai_sessions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples (id) on delete cascade,
  kind text not null default 'mediator' check (kind = 'mediator'),
  status text not null default 'collecting'
    check (status in ('collecting', 'summarized', 'agreed', 'closed')),
  topic text not null check (char_length(topic) between 1 and 140),
  initiated_by uuid not null references public.profiles (id) on delete cascade,
  summary jsonb,
  solutions jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_sessions_couple_idx on public.ai_sessions (couple_id, created_at desc);
create trigger ai_sessions_updated_at before update on public.ai_sessions
  for each row execute function public.set_updated_at();

create table public.ai_session_statements (
  session_id uuid not null references public.ai_sessions (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  what_happened text not null check (char_length(what_happened) between 1 and 2000),
  how_felt text not null check (char_length(how_felt) between 1 and 1000),
  what_needed text check (char_length(what_needed) <= 1000),
  submitted_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

create table public.ai_solution_votes (
  session_id uuid not null references public.ai_sessions (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  solution_id text not null check (char_length(solution_id) between 1 and 40),
  voted_at timestamptz not null default now(),
  primary key (session_id, user_id)
);

create table public.ai_agreements (
  session_id uuid primary key references public.ai_sessions (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  solution_id text not null,
  solution_title text not null,
  solution_text text not null,
  agreed_at timestamptz not null default now()
);

-- Written only by Edge Functions (service role) for per-user AI rate limiting.
create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index ai_usage_user_idx on public.ai_usage (user_id, created_at desc);

-- Future billing; present so the data model is ready, no payments are processed.
create table public.subscriptions (
  couple_id uuid primary key references public.couples (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'plus')),
  status text not null default 'active' check (status in ('active', 'canceled', 'past_due')),
  provider text,
  provider_customer_id text,
  current_period_end timestamptz,
  created_at timestamptz not null default now()
);
