-- True Lover — internal helpers, points engine, streaks, achievements and triggers.
-- All functions are SECURITY DEFINER with an empty search_path. Internal functions are
-- not executable by clients (see grants in 20260101000005_grants.sql).

-- ---------------------------------------------------------------------------
-- Membership helpers (used by RLS policies and RPCs)
-- ---------------------------------------------------------------------------
create or replace function public.current_couple_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.couple_id
  from public.couple_members m
  join public.couples c on c.id = m.couple_id
  where m.user_id = auth.uid() and m.left_at is null and c.status = 'active'
  limit 1;
$$;

create or replace function public.is_couple_member(p_couple uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_couple is not null and p_couple = public.current_couple_id();
$$;

-- Any live membership, including a still-pending couple (needed to read your own invite code).
create or replace function public.is_member_of(p_couple uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.couple_members m
    where m.couple_id = p_couple and m.user_id = auth.uid() and m.left_at is null);
$$;

create or replace function public.partner_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select m2.user_id
  from public.couple_members m
  join public.couple_members m2 on m2.couple_id = m.couple_id and m2.user_id <> m.user_id and m2.left_at is null
  join public.couples c on c.id = m.couple_id
  where m.user_id = auth.uid() and m.left_at is null and c.status = 'active'
  limit 1;
$$;

create or replace function public.valid_timezone(p_tz text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz);
$$;

create or replace function public.couple_today(p_couple uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select c.timezone from public.couples c where c.id = p_couple), 'UTC'))::date;
$$;

-- ---------------------------------------------------------------------------
-- Rate limiting. Returns false once the window quota is exhausted.
-- Callers must RETURN a status (not raise) so the counter increment is committed.
-- ---------------------------------------------------------------------------
create or replace function public.check_rate_limit(p_user uuid, p_bucket text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_hits integer;
begin
  insert into public.rate_limits as r (user_id, bucket, window_start, hits)
  values (p_user, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update set
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds)
                        then now() else r.window_start end,
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds)
                then 1 else r.hits + 1 end
  returning hits into v_hits;
  return v_hits <= p_max;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create or replace function public.create_notification(
  p_user uuid, p_couple uuid, p_type text, p_title text, p_body text default null,
  p_data jsonb default '{}'::jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select pr.notification_prefs ->> p_type from public.profiles pr where pr.id = p_user), 'true') = 'false' then
    return;
  end if;
  insert into public.notifications (user_id, couple_id, type, title, body, data, dedupe_key)
  values (p_user, p_couple, p_type, p_title, p_body, coalesce(p_data, '{}'::jsonb), p_dedupe)
  on conflict (user_id, dedupe_key) do nothing;
end;
$$;

create or replace function public.notify_partner(
  p_couple uuid, p_actor uuid, p_type text, p_title text, p_body text default null,
  p_data jsonb default '{}'::jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in select user_id from public.couple_members
           where couple_id = p_couple and user_id <> p_actor and left_at is null loop
    perform public.create_notification(r.user_id, p_couple, p_type, p_title, p_body, p_data, p_dedupe);
  end loop;
end;
$$;

create or replace function public.notify_both(
  p_couple uuid, p_type text, p_title text, p_body text default null,
  p_data jsonb default '{}'::jsonb, p_dedupe text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in select user_id from public.couple_members where couple_id = p_couple and left_at is null loop
    perform public.create_notification(r.user_id, p_couple, p_type, p_title, p_body, p_data, p_dedupe);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- New auth user -> profile
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_username text := lower(coalesce(new.raw_user_meta_data ->> 'username', ''));
  v_display text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
begin
  if v_username !~ '^[a-z0-9_.]{3,24}$'
     or exists (select 1 from public.profiles p where lower(p.username) = v_username) then
    v_username := 'user_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  end if;
  if v_display is null then
    v_display := nullif(split_part(coalesce(new.email, ''), '@', 1), '');
  end if;
  insert into public.profiles (id, username, display_name)
  values (new.id, v_username, left(coalesce(v_display, 'Lover'), 60));
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_username_available(p_username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select lower(p_username) ~ '^[a-z0-9_.]{3,24}$'
     and not exists (select 1 from public.profiles p where lower(p.username) = lower(p_username));
$$;

create or replace function public.validate_profile_private() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.date_of_birth is not null and (
      new.date_of_birth > (current_date - interval '13 years')::date
      or new.date_of_birth < (current_date - interval '120 years')::date) then
    raise exception 'invalid_date_of_birth' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger profile_private_validate before insert or update on public.profile_private
  for each row execute function public.validate_profile_private();

-- ---------------------------------------------------------------------------
-- Generic "referenced rows belong to the same couple" guard
-- usage: execute function assert_same_couple('table:column', ...)
-- ---------------------------------------------------------------------------
create or replace function public.assert_same_couple() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  i integer;
  v_tbl text;
  v_col text;
  v_ref uuid;
  v_ok boolean;
  v_new jsonb := to_jsonb(new);
begin
  for i in 0 .. tg_nargs - 1 loop
    v_tbl := split_part(tg_argv[i], ':', 1);
    v_col := split_part(tg_argv[i], ':', 2);
    v_ref := nullif(v_new ->> v_col, '')::uuid;
    if v_ref is not null then
      execute format('select exists (select 1 from public.%I where id = $1 and couple_id = $2)', v_tbl)
        into v_ok using v_ref, (v_new ->> 'couple_id')::uuid;
      if not v_ok then
        raise exception 'cross_couple_reference' using errcode = '42501';
      end if;
    end if;
  end loop;
  return new;
end;
$$;

create trigger messages_same_couple before insert or update on public.messages
  for each row execute function public.assert_same_couple('media:media_id', 'messages:reply_to_id');
create trigger reactions_same_couple before insert on public.message_reactions
  for each row execute function public.assert_same_couple('messages:message_id');
create trigger memory_media_same_couple before insert on public.memory_media
  for each row execute function public.assert_same_couple('memories:memory_id', 'media:media_id');
create trigger journal_media_same_couple before insert on public.journal_media
  for each row execute function public.assert_same_couple('journal_entries:journal_id', 'media:media_id');
create trigger scrapbook_items_same_couple before insert or update on public.scrapbook_items
  for each row execute function public.assert_same_couple(
    'scrapbook_pages:page_id', 'media:media_id', 'memories:memory_id', 'drawings:drawing_id');
create trigger playlist_items_same_couple before insert on public.playlist_items
  for each row execute function public.assert_same_couple('playlists:playlist_id');
create trigger listen_sessions_same_couple before insert or update on public.listen_sessions
  for each row execute function public.assert_same_couple('playlists:playlist_id', 'playlist_items:current_item_id');
create trigger drawings_same_couple before insert or update on public.drawings
  for each row execute function public.assert_same_couple('media:media_id', 'memories:memory_id');
create trigger memories_same_couple before insert or update on public.memories
  for each row execute function public.assert_same_couple('drawings:drawing_id');
create trigger claims_same_couple before insert on public.wishlist_item_claims
  for each row execute function public.assert_same_couple('wishlist_items:item_id');

-- Couples have at most two live members.
create or replace function public.limit_couple_members() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.left_at is null and (
      select count(*) from public.couple_members m
      where m.couple_id = new.couple_id and m.left_at is null) >= 2 then
    raise exception 'couple_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger couple_members_limit before insert on public.couple_members
  for each row execute function public.limit_couple_members();

-- Losing a member (e.g. account deletion) disconnects the couple.
create or replace function public.disconnect_on_member_loss() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.couples c
     set status = 'disconnected', disconnected_at = now()
   where c.id = old.couple_id and c.status = 'active'
     and (select count(*) from public.couple_members m
          where m.couple_id = c.id and m.left_at is null and m.user_id <> old.user_id) < 2;
  -- Free the remaining partner so they can start or join a new couple.
  if found then
    update public.couple_members set left_at = now() where couple_id = old.couple_id and left_at is null;
  end if;
  return old;
end;
$$;
create trigger couple_members_loss after delete on public.couple_members
  for each row execute function public.disconnect_on_member_loss();

-- Memory tags must be members of the couple.
create or replace function public.validate_memory() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.tagged_user_ids <> '{}' and not (new.tagged_user_ids <@ array(
      select m.user_id from public.couple_members m where m.couple_id = new.couple_id and m.left_at is null)) then
    raise exception 'invalid_tagged_user' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger memories_validate before insert or update on public.memories
  for each row execute function public.validate_memory();

-- ---------------------------------------------------------------------------
-- Love points engine
-- ---------------------------------------------------------------------------
create or replace function public.couple_level(p_lifetime integer) returns smallint
language sql immutable set search_path = '' as $$
  select (case
    when p_lifetime >= 3000 then 6
    when p_lifetime >= 1500 then 5
    when p_lifetime >= 700 then 4
    when p_lifetime >= 300 then 3
    when p_lifetime >= 100 then 2
    else 1 end)::smallint;
$$;

-- Idempotent and transaction-safe: the unique (couple_id, idempotency_key) index blocks
-- double awards and the love_points row is locked for the balance update.
create or replace function public.award_points(
  p_couple uuid, p_amount integer, p_reason text, p_user uuid,
  p_ref_type text, p_ref_id uuid, p_key text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_txn uuid;
begin
  if p_amount = 0 then
    return false;
  end if;
  perform 1 from public.love_points where couple_id = p_couple for update;
  insert into public.point_transactions (couple_id, user_id, amount, reason, ref_type, ref_id, idempotency_key)
  values (p_couple, p_user, p_amount, p_reason, p_ref_type, p_ref_id, p_key)
  on conflict (couple_id, idempotency_key) do nothing
  returning id into v_txn;
  if v_txn is null then
    return false;
  end if;
  update public.love_points
     set balance = balance + p_amount,
         lifetime_earned = lifetime_earned + greatest(p_amount, 0),
         level = public.couple_level(lifetime_earned + greatest(p_amount, 0)),
         updated_at = now()
   where couple_id = p_couple;
  perform public.evaluate_achievements(p_couple);
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Streaks (forgiving: one missed day never breaks a streak)
-- ---------------------------------------------------------------------------
create or replace function public.record_activity(p_couple uuid, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := public.couple_today(p_couple);
  v_last date;
  v_current integer;
  v_new integer;
begin
  insert into public.couple_activity (couple_id, activity_date, kind)
  values (p_couple, v_today, p_kind) on conflict do nothing;

  select last_activity_date, current_streak into v_last, v_current
    from public.love_streaks where couple_id = p_couple for update;
  if not found then
    insert into public.love_streaks (couple_id) values (p_couple);
    v_last := null; v_current := 0;
  end if;
  if v_last = v_today then
    return;
  end if;
  v_new := case when v_last is null then 1
                when v_today - v_last <= 2 then v_current + 1
                else 1 end;
  update public.love_streaks
     set current_streak = v_new,
         longest_streak = greatest(longest_streak, v_new),
         last_activity_date = v_today,
         updated_at = now()
   where couple_id = p_couple;

  if v_new in (7, 30, 100) then
    perform public.award_points(p_couple, case v_new when 7 then 10 when 30 then 25 else 50 end,
      'streak_bonus', null, 'streak', null, 'streak:' || v_new || ':' || (v_today - v_new));
  end if;
  perform public.evaluate_achievements(p_couple);
end;
$$;

create or replace function public.streak_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_today date;
  v_ls public.love_streaks;
  v_weekly integer := 0;
  v_monthly integer := 0;
  v_cursor date;
  v_completed integer;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  v_today := public.couple_today(v_cid);
  select * into v_ls from public.love_streaks where couple_id = v_cid;

  v_cursor := date_trunc('week', v_today)::date;
  if not exists (select 1 from public.couple_activity a where a.couple_id = v_cid
                 and date_trunc('week', a.activity_date)::date = v_cursor) then
    v_cursor := v_cursor - 7;
  end if;
  while exists (select 1 from public.couple_activity a where a.couple_id = v_cid
                and date_trunc('week', a.activity_date)::date = v_cursor) loop
    v_weekly := v_weekly + 1;
    v_cursor := v_cursor - 7;
  end loop;

  v_cursor := date_trunc('month', v_today)::date;
  if not exists (select 1 from public.couple_activity a where a.couple_id = v_cid
                 and date_trunc('month', a.activity_date)::date = v_cursor) then
    v_cursor := (v_cursor - interval '1 month')::date;
  end if;
  while exists (select 1 from public.couple_activity a where a.couple_id = v_cid
                and date_trunc('month', a.activity_date)::date = v_cursor) loop
    v_monthly := v_monthly + 1;
    v_cursor := (v_cursor - interval '1 month')::date;
  end loop;

  select count(*) into v_completed from public.couple_daily_challenges d
   where d.couple_id = v_cid
     and (select count(*) from public.challenge_completions cc where cc.daily_challenge_id = d.id) = 2;

  return jsonb_build_object(
    'current', case when v_ls.last_activity_date is null or v_today - v_ls.last_activity_date > 2
                    then 0 else v_ls.current_streak end,
    'longest', coalesce(v_ls.longest_streak, 0),
    'last_activity_date', v_ls.last_activity_date,
    'active_today', coalesce(v_ls.last_activity_date = v_today, false),
    'weekly', v_weekly,
    'monthly', v_monthly,
    'completed_challenges', v_completed);
end;
$$;

-- ---------------------------------------------------------------------------
-- Achievements
-- ---------------------------------------------------------------------------
create or replace function public.evaluate_achievements(p_couple uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_slug text;
  v_title text;
  v_unlocked boolean;
begin
  for v_slug in select a.slug from public.achievements a loop
    v_unlocked := case v_slug
      when 'first_connection' then exists (select 1 from public.couples c where c.id = p_couple and c.status = 'active')
      when 'first_memory' then exists (select 1 from public.memories m where m.couple_id = p_couple)
      when 'game_night' then (select count(*) from public.game_sessions g where g.couple_id = p_couple and g.status = 'completed') >= 3
      when 'streak_7' then coalesce((select l.longest_streak from public.love_streaks l where l.couple_id = p_couple), 0) >= 7
      when 'streak_30' then coalesce((select l.longest_streak from public.love_streaks l where l.couple_id = p_couple), 0) >= 30
      when 'creative_couple' then (select count(*) from public.drawings d where d.couple_id = p_couple) >= 3
      when 'memory_makers' then (select count(*) from public.memories m where m.couple_id = p_couple) >= 10
      when 'generous_partner' then exists (select 1 from public.reward_redemptions r where r.couple_id = p_couple and r.status = 'completed')
      when 'conflict_solvers' then exists (select 1 from public.ai_agreements g where g.couple_id = p_couple)
      when 'adventure_couple' then (select count(*) from public.memories m where m.couple_id = p_couple and m.kind = 'trip') >= 3
      else false end;
    if v_unlocked then
      insert into public.couple_achievements (couple_id, achievement_slug)
      values (p_couple, v_slug) on conflict do nothing;
      if found then
        select title into v_title from public.achievements where slug = v_slug;
        perform public.notify_both(p_couple, 'achievement', 'Achievement unlocked: ' || v_title,
          null, jsonb_build_object('slug', v_slug), 'ach:' || v_slug);
      end if;
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Message triggers
-- ---------------------------------------------------------------------------
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.user_blocks b
             where (b.blocker_id = new.sender_id and b.blocked_id <> new.sender_id and exists (
                      select 1 from public.couple_members m where m.couple_id = new.couple_id and m.user_id = b.blocked_id))
                or (b.blocked_id = new.sender_id and exists (
                      select 1 from public.couple_members m where m.couple_id = new.couple_id and m.user_id = b.blocker_id))) then
    raise exception 'blocked' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger messages_block_check before insert on public.messages
  for each row execute function public.messages_before_insert();

create or replace function public.messages_before_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.id <> old.id or new.couple_id <> old.couple_id or new.sender_id <> old.sender_id
     or new.kind <> old.kind or new.created_at <> old.created_at
     or new.reply_to_id is distinct from old.reply_to_id then
    raise exception 'immutable_message_fields' using errcode = '42501';
  end if;
  if new.read_at is distinct from old.read_at then
    if old.sender_id = auth.uid() then
      raise exception 'cannot_mark_own_message_read' using errcode = '42501';
    end if;
    new.body := old.body; new.media_id := old.media_id; new.gif_url := old.gif_url;
    new.deleted_at := old.deleted_at; new.edited_at := old.edited_at;
    return new;
  end if;
  if old.sender_id is distinct from auth.uid() then
    raise exception 'not_message_author' using errcode = '42501';
  end if;
  if old.deleted_at is not null then
    raise exception 'message_deleted' using errcode = 'P0001';
  end if;
  if new.deleted_at is not null then
    new.body := null; new.media_id := null; new.gif_url := null; new.edited_at := old.edited_at;
  elsif new.body is distinct from old.body then
    if old.kind <> 'text' then
      raise exception 'only_text_editable' using errcode = 'P0001';
    end if;
    new.edited_at := now();
  end if;
  return new;
end;
$$;
create trigger messages_guard_update before update on public.messages
  for each row execute function public.messages_before_update();

create or replace function public.messages_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := public.couple_today(new.couple_id);
  v_tz text;
begin
  perform public.notify_partner(new.couple_id, new.sender_id, 'new_message', 'New message',
    null, jsonb_build_object('couple_id', new.couple_id), null)
  where not exists (
    select 1 from public.notifications n
    where n.couple_id = new.couple_id and n.type = 'new_message' and n.read_at is null
      and n.user_id <> new.sender_id);

  select timezone into v_tz from public.couples where id = new.couple_id;
  if exists (select 1 from public.messages m
             where m.couple_id = new.couple_id and m.sender_id <> new.sender_id and m.deleted_at is null
               and (m.created_at at time zone coalesce(v_tz, 'UTC'))::date = v_today) then
    perform public.record_activity(new.couple_id, 'message');
  end if;
  return new;
end;
$$;
create trigger messages_notify after insert on public.messages
  for each row execute function public.messages_after_insert();

-- ---------------------------------------------------------------------------
-- Content triggers: memories, journal, wishlist
-- ---------------------------------------------------------------------------
create or replace function public.memories_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := public.couple_today(new.couple_id);
  v_tz text;
begin
  select timezone into v_tz from public.couples where id = new.couple_id;
  -- Cap point farming: only the first three memories each day earn points.
  if (select count(*) from public.point_transactions t
       where t.couple_id = new.couple_id and t.reason = 'memory'
         and (t.created_at at time zone coalesce(v_tz, 'UTC'))::date = v_today) < 3 then
    perform public.award_points(new.couple_id, 10, 'memory', new.created_by, 'memory', new.id, 'memory:' || new.id);
  end if;
  perform public.record_activity(new.couple_id, 'memory');
  return new;
end;
$$;
create trigger memories_award after insert on public.memories
  for each row execute function public.memories_after_insert();

create or replace function public.journal_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.visibility = 'shared' then
    perform public.record_activity(new.couple_id, 'journal');
  end if;
  return new;
end;
$$;
create trigger journal_activity after insert on public.journal_entries
  for each row execute function public.journal_after_insert();

create or replace function public.wishlist_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.visibility = 'shared' then
    perform public.notify_partner(new.couple_id, new.owner_id, 'wishlist_update',
      'Wishlist updated', new.name, jsonb_build_object('item_id', new.id), 'wish:' || new.id);
  end if;
  return new;
end;
$$;
create trigger wishlist_notify after insert on public.wishlist_items
  for each row execute function public.wishlist_after_insert();

-- ---------------------------------------------------------------------------
-- Policy helper predicates (SECURITY DEFINER to avoid recursive RLS evaluation)
-- ---------------------------------------------------------------------------
create or replace function public.has_participated(p_session uuid, p_round smallint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.game_answers a
                 where a.session_id = p_session and a.round_index = p_round and a.user_id = auth.uid());
$$;

create or replace function public.statements_complete(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.ai_session_statements s where s.session_id = p_session) = 2;
$$;

create or replace function public.votes_complete(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.ai_solution_votes v where v.session_id = p_session) = 2;
$$;

create or replace function public.can_read_journal(p_journal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.journal_entries j
                 where j.id = p_journal and public.is_couple_member(j.couple_id)
                   and (j.visibility = 'shared' or j.author_id = auth.uid()));
$$;

-- Surprise gifts: the item owner may not see claims unless the couple disabled surprises.
create or replace function public.can_see_claim(p_item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.wishlist_items i
    join public.couples c on c.id = i.couple_id
    where i.id = p_item and public.is_couple_member(i.couple_id)
      and (i.owner_id <> auth.uid() or not c.surprise_gifts));
$$;

create or replace function public.can_claim_item(p_item uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.wishlist_items i
    where i.id = p_item and public.is_couple_member(i.couple_id)
      and i.owner_id <> auth.uid() and i.visibility = 'shared');
$$;

create or replace function public.storage_couple_id(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid else null end;
$$;

create or replace function public.is_partner_of(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and p_user = public.partner_id();
$$;
