-- True Lover — client-callable RPCs. Every sensitive operation is validated here, on the
-- server, regardless of what the UI does. Errors use short machine-readable messages.

-- ---------------------------------------------------------------------------
-- Couple lifecycle
-- ---------------------------------------------------------------------------
create or replace function public.generate_couple_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  v_code text := '';
  i integer;
begin
  for i in 0 .. 5 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return 'TL-' || v_code;
end;
$$;

create or replace function public.seed_default_rewards(p_couple uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.rewards (couple_id, name, description, points_required, is_default)
  values
    (p_couple, 'Chocolate', 'A little sweetness, just because.', 10, true),
    (p_couple, 'Teddy Bear', 'Something soft to hug when you are apart.', 25, true),
    (p_couple, 'Skincare Product', 'A little pampering, picked with love.', 50, true),
    (p_couple, 'Flower Bouquet', 'Fresh flowers, just for you.', 75, true),
    (p_couple, 'A Day Together', 'Your partner covers the expenses for a day/date.', 100, true);
$$;

create or replace function public.create_couple(p_timezone text default 'UTC') returns public.couples
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_couple public.couples;
  v_code text;
  v_tz text := case when p_timezone is not null and public.valid_timezone(p_timezone) then p_timezone else 'UTC' end;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  select c.* into v_couple from public.couples c
    join public.couple_members m on m.couple_id = c.id
   where m.user_id = v_uid and m.left_at is null and c.status in ('pending', 'active');
  if found then
    return v_couple;
  end if;
  loop
    v_code := public.generate_couple_code();
    exit when not exists (select 1 from public.couples where code = v_code);
  end loop;
  insert into public.couples (code, created_by, timezone) values (v_code, v_uid, v_tz) returning * into v_couple;
  insert into public.couple_members (couple_id, user_id, role) values (v_couple.id, v_uid, 'creator');
  insert into public.love_points (couple_id) values (v_couple.id);
  insert into public.love_streaks (couple_id) values (v_couple.id);
  perform public.seed_default_rewards(v_couple.id);
  return v_couple;
end;
$$;

-- Returns a status object rather than raising, so failed guesses still count against the rate limit.
create or replace function public.join_couple(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_target public.couples;
  v_mine public.couples;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not public.check_rate_limit(v_uid, 'join_couple', 10, 3600) then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  if v_code !~ '^TL-[A-HJ-NP-Z2-9]{6}$' then
    return jsonb_build_object('status', 'invalid_code');
  end if;
  select * into v_target from public.couples where code = v_code and status = 'pending' for update;
  if not found then
    return jsonb_build_object('status', 'invalid_code');
  end if;
  if exists (select 1 from public.couple_members m
             where m.couple_id = v_target.id and m.user_id = v_uid and m.left_at is null) then
    return jsonb_build_object('status', 'own_code');
  end if;

  select c.* into v_mine from public.couples c
    join public.couple_members m on m.couple_id = c.id
   where m.user_id = v_uid and m.left_at is null;
  if found then
    if v_mine.status = 'active' then
      return jsonb_build_object('status', 'already_connected');
    end if;
    -- Discard the joiner's own, still-empty pending couple.
    delete from public.couples where id = v_mine.id and status = 'pending';
  end if;

  insert into public.couple_members (couple_id, user_id, role) values (v_target.id, v_uid, 'member');
  update public.couples set status = 'active', connected_at = now() where id = v_target.id;
  perform public.notify_partner(v_target.id, v_uid, 'partner_connected', 'You two are connected',
    'Your partner joined your little world.', jsonb_build_object('couple_id', v_target.id), 'connected');
  perform public.evaluate_achievements(v_target.id);
  perform public.record_activity(v_target.id, 'message');
  return jsonb_build_object('status', 'connected', 'couple_id', v_target.id);
exception when unique_violation then
  return jsonb_build_object('status', 'already_connected');
end;
$$;

create or replace function public.update_couple_details(p_patch jsonb) returns public.couples
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_couple public.couples;
  v_photo text;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  select * into v_couple from public.couples where id = v_cid for update;

  if p_patch ? 'nickname' then
    v_couple.nickname := nullif(btrim(p_patch ->> 'nickname'), '');
  end if;
  if p_patch ? 'relationship_start_date' then
    v_couple.relationship_start_date := nullif(p_patch ->> 'relationship_start_date', '')::date;
    if v_couple.relationship_start_date > current_date + 1 then
      raise exception 'invalid_date' using errcode = '22023';
    end if;
  end if;
  if p_patch ? 'anniversary_date' then
    v_couple.anniversary_date := nullif(p_patch ->> 'anniversary_date', '')::date;
  end if;
  if p_patch ? 'photo_path' then
    v_photo := nullif(p_patch ->> 'photo_path', '');
    if v_photo is not null and public.storage_couple_id(v_photo) is distinct from v_cid then
      raise exception 'invalid_photo_path' using errcode = '42501';
    end if;
    v_couple.photo_path := v_photo;
  end if;
  if p_patch ? 'timezone' and public.valid_timezone(p_patch ->> 'timezone') then
    v_couple.timezone := p_patch ->> 'timezone';
  end if;
  if p_patch ? 'surprise_gifts' then
    v_couple.surprise_gifts := (p_patch ->> 'surprise_gifts')::boolean;
  end if;
  if coalesce((p_patch ->> 'complete_setup')::boolean, false) and v_couple.setup_completed_at is null then
    v_couple.setup_completed_at := now();
  end if;

  update public.couples set
    nickname = v_couple.nickname,
    relationship_start_date = v_couple.relationship_start_date,
    anniversary_date = v_couple.anniversary_date,
    photo_path = v_couple.photo_path,
    timezone = v_couple.timezone,
    surprise_gifts = v_couple.surprise_gifts,
    setup_completed_at = v_couple.setup_completed_at
  where id = v_cid returning * into v_couple;

  if v_couple.relationship_start_date is not null then
    insert into public.calendar_events (couple_id, created_by, title, event_date, kind, recurs_yearly, system_key)
    values (v_cid, auth.uid(), 'Our relationship began', v_couple.relationship_start_date, 'relationship_start', false, 'relationship_start')
    on conflict (couple_id, system_key) do update set event_date = excluded.event_date;
  end if;
  if v_couple.anniversary_date is not null then
    insert into public.calendar_events (couple_id, created_by, title, event_date, kind, recurs_yearly, system_key)
    values (v_cid, auth.uid(), 'Our anniversary', v_couple.anniversary_date, 'anniversary', true, 'anniversary')
    on conflict (couple_id, system_key) do update set event_date = excluded.event_date;
  end if;
  return v_couple;
end;
$$;

create or replace function public.disconnect_couple(p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
begin
  if p_confirm is distinct from 'DISCONNECT' then
    raise exception 'confirmation_required' using errcode = 'P0001';
  end if;
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  perform public.notify_partner(v_cid, v_uid, 'system', 'Your partner disconnected',
    'Your shared space has been archived.', '{}'::jsonb, 'disconnect:' || v_cid);
  update public.couples set status = 'disconnected', disconnected_at = now() where id = v_cid;
  update public.couple_members set left_at = now() where couple_id = v_cid and left_at is null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Presence, chat
-- ---------------------------------------------------------------------------
create or replace function public.touch_presence() returns void
language sql security definer set search_path = '' as $$
  update public.profiles set last_seen_at = now() where id = auth.uid();
$$;

create or replace function public.mark_messages_read() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_count integer := 0;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  update public.couple_members set last_read_at = now() where couple_id = v_cid and user_id = v_uid;
  if (select read_receipts from public.profiles where id = v_uid) then
    update public.messages set read_at = now()
     where couple_id = v_cid and sender_id <> v_uid and read_at is null and deleted_at is null;
    get diagnostics v_count = row_count;
  end if;
  update public.notifications set read_at = now()
   where user_id = v_uid and couple_id = v_cid and type = 'new_message' and read_at is null;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Daily challenges
-- ---------------------------------------------------------------------------
create or replace function public.get_or_create_daily_challenge() returns public.couple_daily_challenges
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_today date;
  v_row public.couple_daily_challenges;
  v_challenge uuid;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  v_today := public.couple_today(v_cid);
  select * into v_row from public.couple_daily_challenges where couple_id = v_cid and challenge_date = v_today;
  if found then
    return v_row;
  end if;

  select c.id into v_challenge
    from public.challenges c
   where c.is_special = (extract(dow from v_today) = 0)
   order by exists (select 1 from public.couple_daily_challenges d
                    where d.couple_id = v_cid and d.challenge_id = c.id and d.challenge_date > v_today - 14),
            md5(v_cid::text || v_today::text || c.slug)
   limit 1;
  if v_challenge is null then
    select id into v_challenge from public.challenges order by md5(v_cid::text || v_today::text || slug) limit 1;
  end if;
  if v_challenge is null then
    raise exception 'no_challenges' using errcode = 'P0001';
  end if;

  insert into public.couple_daily_challenges (couple_id, challenge_id, challenge_date)
  values (v_cid, v_challenge, v_today)
  on conflict (couple_id, challenge_date) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.couple_daily_challenges where couple_id = v_cid and challenge_date = v_today;
  else
    perform public.notify_both(v_cid, 'new_challenge', 'Today''s Love Challenge is ready',
      null, jsonb_build_object('daily_challenge_id', v_row.id), 'challenge:' || v_row.id);
  end if;
  return v_row;
end;
$$;

create or replace function public.complete_daily_challenge(p_daily uuid, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_daily public.couple_daily_challenges;
  v_ch public.challenges;
  v_count integer;
  v_awarded boolean := false;
  v_inserted uuid;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  select * into v_daily from public.couple_daily_challenges where id = p_daily and couple_id = v_cid;
  if not found then
    raise exception 'challenge_not_found' using errcode = 'P0001';
  end if;
  if v_daily.challenge_date <> public.couple_today(v_cid) then
    raise exception 'challenge_expired' using errcode = 'P0001';
  end if;
  select * into v_ch from public.challenges where id = v_daily.challenge_id;

  insert into public.challenge_completions (daily_challenge_id, couple_id, user_id, note)
  values (p_daily, v_cid, v_uid, nullif(left(btrim(coalesce(p_note, '')), 1000), ''))
  on conflict (daily_challenge_id, user_id) do nothing
  returning id into v_inserted;

  select count(*) into v_count from public.challenge_completions where daily_challenge_id = p_daily;
  if v_inserted is not null then
    if v_count = 2 then
      v_awarded := public.award_points(v_cid, v_ch.points,
        case when v_ch.is_special then 'special_challenge' else 'daily_challenge' end,
        null, 'daily_challenge', p_daily, 'challenge:' || p_daily);
      perform public.record_activity(v_cid, 'challenge');
      perform public.notify_both(v_cid, 'challenge_completed', 'Challenge complete! +' || v_ch.points || ' Love Points',
        v_ch.title, jsonb_build_object('daily_challenge_id', p_daily), 'challenge-done:' || p_daily);
    else
      perform public.notify_partner(v_cid, v_uid, 'challenge_completed', 'Your partner completed today''s challenge',
        v_ch.title, jsonb_build_object('daily_challenge_id', p_daily), 'challenge-half:' || p_daily);
    end if;
  end if;
  return jsonb_build_object('completions', v_count, 'both_completed', v_count = 2,
    'points_awarded', case when v_awarded then v_ch.points else 0 end);
end;
$$;

-- ---------------------------------------------------------------------------
-- Rewards
-- ---------------------------------------------------------------------------
create or replace function public.request_reward(p_reward uuid) returns public.reward_redemptions
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_reward public.rewards;
  v_balance integer;
  v_row public.reward_redemptions;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  if not public.check_rate_limit(v_uid, 'request_reward', 20, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select * into v_reward from public.rewards where id = p_reward and couple_id = v_cid and is_active;
  if not found then
    raise exception 'reward_not_found' using errcode = 'P0001';
  end if;
  select balance into v_balance from public.love_points where couple_id = v_cid;
  if v_balance < v_reward.points_required then
    raise exception 'insufficient_points' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.reward_redemptions r
             where r.couple_id = v_cid and r.requested_by = v_uid and r.reward_id = p_reward and r.status = 'requested') then
    raise exception 'already_requested' using errcode = 'P0001';
  end if;
  insert into public.reward_redemptions (couple_id, reward_id, reward_name, points_cost, requested_by)
  values (v_cid, v_reward.id, v_reward.name, v_reward.points_required, v_uid)
  returning * into v_row;
  perform public.notify_partner(v_cid, v_uid, 'reward_request', 'A reward has been requested',
    v_reward.name, jsonb_build_object('redemption_id', v_row.id), 'redeem-req:' || v_row.id);
  return v_row;
end;
$$;

create or replace function public.respond_redemption(p_id uuid, p_action text) returns public.reward_redemptions
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_row public.reward_redemptions;
  v_balance integer;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  if p_action not in ('accept', 'decline') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  select * into v_row from public.reward_redemptions where id = p_id and couple_id = v_cid for update;
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0001';
  end if;
  if v_row.requested_by = v_uid then
    raise exception 'cannot_respond_to_own_request' using errcode = '42501';
  end if;
  if v_row.status <> 'requested' then
    raise exception 'already_responded' using errcode = 'P0001';
  end if;

  if p_action = 'accept' then
    select balance into v_balance from public.love_points where couple_id = v_cid for update;
    if v_balance < v_row.points_cost then
      raise exception 'insufficient_points' using errcode = 'P0001';
    end if;
    insert into public.point_transactions (couple_id, user_id, amount, reason, ref_type, ref_id, idempotency_key)
    values (v_cid, v_row.requested_by, -v_row.points_cost, 'reward_redemption', 'reward_redemption', v_row.id, 'redeem:' || v_row.id);
    update public.love_points set balance = balance - v_row.points_cost, updated_at = now() where couple_id = v_cid;
  end if;

  update public.reward_redemptions
     set status = case p_action when 'accept' then 'accepted' else 'declined' end,
         responded_by = v_uid, responded_at = now()
   where id = p_id returning * into v_row;
  perform public.create_notification(v_row.requested_by, v_cid, 'reward_update',
    case p_action when 'accept' then 'Your reward was accepted' else 'Your reward request was declined' end,
    v_row.reward_name, jsonb_build_object('redemption_id', v_row.id), 'redeem-resp:' || v_row.id);
  return v_row;
end;
$$;

create or replace function public.complete_redemption(p_id uuid) returns public.reward_redemptions
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_row public.reward_redemptions;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  select * into v_row from public.reward_redemptions where id = p_id and couple_id = v_cid for update;
  if not found then
    raise exception 'redemption_not_found' using errcode = 'P0001';
  end if;
  if v_row.requested_by = v_uid then
    raise exception 'only_partner_can_complete' using errcode = '42501';
  end if;
  if v_row.status <> 'accepted' then
    raise exception 'not_accepted' using errcode = 'P0001';
  end if;
  update public.reward_redemptions set status = 'completed', completed_at = now()
   where id = p_id returning * into v_row;
  perform public.create_notification(v_row.requested_by, v_cid, 'reward_update', 'Your reward is complete',
    v_row.reward_name, jsonb_build_object('redemption_id', v_row.id), 'redeem-done:' || v_row.id);
  perform public.evaluate_achievements(v_cid);
  return v_row;
end;
$$;

create or replace function public.cancel_redemption(p_id uuid) returns public.reward_redemptions
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.reward_redemptions;
begin
  update public.reward_redemptions set status = 'cancelled'
   where id = p_id and requested_by = auth.uid() and status = 'requested'
     and public.is_couple_member(couple_id)
   returning * into v_row;
  if not found then
    raise exception 'cannot_cancel' using errcode = 'P0001';
  end if;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Games
-- ---------------------------------------------------------------------------
create or replace function public.start_game_session(p_slug text) returns public.game_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_game public.games;
  v_ids uuid[];
  v_row public.game_sessions;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  if not public.check_rate_limit(v_uid, 'start_game', 30, 3600) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  select * into v_game from public.games where slug = p_slug;
  if not found then
    raise exception 'game_not_found' using errcode = 'P0001';
  end if;
  select array_agg(id) into v_ids from (
    select id from public.game_questions where game_slug = p_slug order by random() limit v_game.rounds) q;
  if v_ids is null then
    raise exception 'no_questions' using errcode = 'P0001';
  end if;
  insert into public.game_sessions (couple_id, game_slug, created_by, question_ids, total_rounds)
  values (v_cid, p_slug, v_uid, v_ids, cardinality(v_ids)) returning * into v_row;
  perform public.notify_partner(v_cid, v_uid, 'game_invitation', 'Game invitation: ' || v_game.title,
    'Your partner started a game. Come play!', jsonb_build_object('session_id', v_row.id, 'game', p_slug),
    'game:' || v_row.id);
  return v_row;
end;
$$;

create or replace function public.submit_game_answer(p_session uuid, p_round integer, p_role text, p_value text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_session public.game_sessions;
  v_game public.games;
  v_q public.game_questions;
  v_value text := btrim(coalesce(p_value, ''));
  v_answerer uuid;
  v_other uuid;
  v_answer public.game_answers;
  v_correct boolean;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  select * into v_session from public.game_sessions where id = p_session and couple_id = v_cid;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0001';
  end if;
  if v_session.status <> 'active' then
    raise exception 'session_not_active' using errcode = 'P0001';
  end if;
  if p_round < 0 or p_round >= v_session.total_rounds then
    raise exception 'invalid_round' using errcode = '22023';
  end if;
  if char_length(v_value) not between 1 and 500 then
    raise exception 'invalid_answer' using errcode = '22023';
  end if;
  select * into v_game from public.games where slug = v_session.game_slug;
  select * into v_q from public.game_questions where id = v_session.question_ids[p_round + 1];
  v_other := (select m.user_id from public.couple_members m
               where m.couple_id = v_cid and m.left_at is null and m.user_id <> v_session.created_by);
  if v_uid <> v_session.created_by and v_uid is distinct from v_other then
    raise exception 'not_a_player' using errcode = '42501';
  end if;
  v_answerer := case when p_round % 2 = 0 then v_session.created_by else v_other end;
  if v_q.options is not null and p_role in ('answer', 'guess', 'choice') and not (v_q.options ? v_value) then
    raise exception 'invalid_option' using errcode = '22023';
  end if;

  if v_game.mode = 'predict' then
    if p_role = 'answer' then
      if v_uid <> v_answerer then raise exception 'not_your_turn' using errcode = '42501'; end if;
    elsif p_role = 'guess' then
      if v_uid = v_answerer then raise exception 'not_your_turn' using errcode = '42501'; end if;
      select * into v_answer from public.game_answers
       where session_id = p_session and round_index = p_round and role = 'answer';
      if not found then raise exception 'answer_not_ready' using errcode = 'P0001'; end if;
      if v_q.options is not null then
        v_correct := (v_value = v_answer.value);
      end if;
    elsif p_role = 'judge' then
      if v_uid <> v_answerer or v_q.options is not null then
        raise exception 'not_allowed' using errcode = '42501';
      end if;
      if v_value not in ('yes', 'no') then raise exception 'invalid_answer' using errcode = '22023'; end if;
      update public.game_answers set is_correct = (v_value = 'yes')
       where session_id = p_session and round_index = p_round and role = 'guess' and is_correct is null;
      if not found then raise exception 'guess_not_ready' using errcode = 'P0001'; end if;
    else
      raise exception 'invalid_role' using errcode = '22023';
    end if;
  elsif v_game.mode = 'both_choose' then
    if p_role <> 'choice' then raise exception 'invalid_role' using errcode = '22023'; end if;
  else
    if p_role <> 'answer' or v_uid <> v_answerer then raise exception 'not_your_turn' using errcode = '42501'; end if;
  end if;

  begin
    insert into public.game_answers (session_id, couple_id, round_index, user_id, role, value, is_correct)
    values (p_session, v_cid, p_round, v_uid, p_role, v_value, v_correct);
  exception when unique_violation then
    raise exception 'already_submitted' using errcode = 'P0001';
  end;
  return jsonb_build_object('is_correct', v_correct);
end;
$$;

create or replace function public.complete_game_session(p_session uuid) returns public.game_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_session public.game_sessions;
  v_game public.games;
  v_round integer;
  v_done boolean;
  v_correct integer := 0;
  v_matched integer := 0;
  v_points integer;
  v_tz text;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  select * into v_session from public.game_sessions where id = p_session and couple_id = v_cid for update;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0001';
  end if;
  if v_session.status = 'completed' then
    return v_session;
  end if;
  select * into v_game from public.games where slug = v_session.game_slug;

  for v_round in 0 .. v_session.total_rounds - 1 loop
    v_done := case v_game.mode
      when 'predict' then exists (select 1 from public.game_answers a
        where a.session_id = p_session and a.round_index = v_round and a.role = 'guess' and a.is_correct is not null)
      when 'both_choose' then (select count(*) from public.game_answers a
        where a.session_id = p_session and a.round_index = v_round and a.role = 'choice') = 2
      else exists (select 1 from public.game_answers a
        where a.session_id = p_session and a.round_index = v_round and a.role = 'answer') end;
    if not v_done then
      raise exception 'game_not_finished' using errcode = 'P0001';
    end if;
    if v_game.mode = 'both_choose' and (select count(distinct a.value) from public.game_answers a
        where a.session_id = p_session and a.round_index = v_round and a.role = 'choice') = 1 then
      v_matched := v_matched + 1;
    end if;
  end loop;
  select count(*) into v_correct from public.game_answers a
   where a.session_id = p_session and a.role = 'guess' and a.is_correct;

  v_points := 10 + case when v_game.mode = 'predict' then least(v_correct * 2, 10) else 0 end;
  select timezone into v_tz from public.couples where id = v_cid;
  -- Daily cap keeps games relaxed rather than a points grind: three rewarded games per day.
  if (select count(*) from public.point_transactions t
       where t.couple_id = v_cid and t.reason in ('game', 'quiz')
         and (t.created_at at time zone coalesce(v_tz, 'UTC'))::date = public.couple_today(v_cid)) >= 3 then
    v_points := 0;
  end if;

  update public.game_sessions
     set status = 'completed', completed_at = now(), correct_count = v_correct,
         matched_count = v_matched, points_awarded = v_points
   where id = p_session returning * into v_session;
  if v_points > 0 then
    perform public.award_points(v_cid, v_points, case when v_game.mode = 'predict' then 'quiz' else 'game' end,
      null, 'game_session', p_session, 'game:' || p_session);
  end if;
  perform public.record_activity(v_cid, 'game');
  return v_session;
end;
$$;

-- ---------------------------------------------------------------------------
-- AI Love Mediator (the summary itself is written by the ai-mediator Edge Function)
-- ---------------------------------------------------------------------------
create or replace function public.create_mediator_session(p_topic text) returns public.ai_sessions
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_row public.ai_sessions;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  if not public.check_rate_limit(v_uid, 'mediator_session', 10, 86400) then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.ai_sessions (couple_id, topic, initiated_by)
  values (v_cid, left(btrim(coalesce(p_topic, '')), 140), v_uid) returning * into v_row;
  perform public.notify_partner(v_cid, v_uid, 'system', 'Love Mediator session opened',
    'Your partner would like to talk something through. Share your side when you are ready.',
    jsonb_build_object('session_id', v_row.id), 'mediator:' || v_row.id);
  return v_row;
end;
$$;

create or replace function public.submit_mediator_statement(
  p_session uuid, p_what text, p_felt text, p_needed text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_session public.ai_sessions;
  v_count integer;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  select * into v_session from public.ai_sessions where id = p_session and couple_id = v_cid;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0001';
  end if;
  if v_session.status <> 'collecting' then
    raise exception 'session_not_collecting' using errcode = 'P0001';
  end if;
  insert into public.ai_session_statements (session_id, couple_id, user_id, what_happened, how_felt, what_needed)
  values (p_session, v_cid, v_uid, left(btrim(coalesce(p_what, '')), 2000), left(btrim(coalesce(p_felt, '')), 1000),
          nullif(left(btrim(coalesce(p_needed, '')), 1000), ''))
  on conflict (session_id, user_id) do update
    set what_happened = excluded.what_happened, how_felt = excluded.how_felt,
        what_needed = excluded.what_needed, submitted_at = now();
  select count(*) into v_count from public.ai_session_statements where session_id = p_session;
  return jsonb_build_object('both_submitted', v_count = 2);
end;
$$;

create or replace function public.vote_ai_solution(p_session uuid, p_solution_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_session public.ai_sessions;
  v_solution jsonb;
  v_votes integer;
  v_distinct integer;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  select * into v_session from public.ai_sessions where id = p_session and couple_id = v_cid for update;
  if not found then
    raise exception 'session_not_found' using errcode = 'P0001';
  end if;
  if v_session.status <> 'summarized' then
    raise exception 'session_not_votable' using errcode = 'P0001';
  end if;
  select s into v_solution from jsonb_array_elements(coalesce(v_session.solutions, '[]'::jsonb)) s
   where s ->> 'id' = p_solution_id;
  if v_solution is null then
    raise exception 'unknown_solution' using errcode = '22023';
  end if;
  insert into public.ai_solution_votes (session_id, couple_id, user_id, solution_id)
  values (p_session, v_cid, v_uid, p_solution_id)
  on conflict (session_id, user_id) do update set solution_id = excluded.solution_id, voted_at = now();

  select count(*), count(distinct solution_id) into v_votes, v_distinct
    from public.ai_solution_votes where session_id = p_session;
  if v_votes = 2 and v_distinct = 1 then
    insert into public.ai_agreements (session_id, couple_id, solution_id, solution_title, solution_text)
    values (p_session, v_cid, p_solution_id, coalesce(v_solution ->> 'title', ''), coalesce(v_solution ->> 'description', ''))
    on conflict do nothing;
    update public.ai_sessions set status = 'agreed' where id = p_session;
    perform public.award_points(v_cid, 25, 'mediator_agreement', null, 'ai_session', p_session, 'mediator:' || p_session);
    perform public.record_activity(v_cid, 'mediator');
    perform public.notify_both(v_cid, 'ai_agreement', 'Agreement reached', coalesce(v_solution ->> 'title', null),
      jsonb_build_object('session_id', p_session), 'agree:' || p_session);
    perform public.evaluate_achievements(v_cid);
    return jsonb_build_object('agreed', true, 'mismatch', false);
  end if;
  return jsonb_build_object('agreed', false, 'mismatch', v_votes = 2 and v_distinct > 1);
end;
$$;

create or replace function public.close_mediator_session(p_session uuid) returns void
language sql security definer set search_path = '' as $$
  update public.ai_sessions set status = 'closed'
   where id = p_session and public.is_couple_member(couple_id) and status in ('collecting', 'summarized');
$$;

-- ---------------------------------------------------------------------------
-- Drawings, reminders
-- ---------------------------------------------------------------------------
create or replace function public.save_drawing(p_session uuid, p_title text, p_media uuid) returns public.drawings
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_uid uuid := auth.uid();
  v_title text := coalesce(nullif(left(btrim(coalesce(p_title, '')), 80), ''), 'Our drawing');
  v_drawing public.drawings;
  v_memory uuid;
begin
  if v_cid is null then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.drawing_sessions s where s.id = p_session and s.couple_id = v_cid) then
    raise exception 'session_not_found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.media m where m.id = p_media and m.couple_id = v_cid and m.mime_type = 'image/png') then
    raise exception 'invalid_media' using errcode = '22023';
  end if;
  insert into public.drawings (couple_id, title, media_id, created_by) values (v_cid, v_title, p_media, v_uid)
  returning * into v_drawing;
  insert into public.memories (couple_id, created_by, title, memory_date, description, kind, drawing_id)
  values (v_cid, v_uid, v_title, public.couple_today(v_cid), 'Drawn together.', 'special', v_drawing.id)
  returning id into v_memory;
  insert into public.memory_media (memory_id, media_id, couple_id) values (v_memory, p_media, v_cid);
  update public.drawings set memory_id = v_memory where id = v_drawing.id returning * into v_drawing;
  update public.drawing_sessions set status = 'saved' where id = p_session;
  perform public.record_activity(v_cid, 'drawing');
  perform public.evaluate_achievements(v_cid);
  return v_drawing;
end;
$$;

create or replace function public.refresh_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_cid uuid := public.current_couple_id();
  v_today date;
  r record;
  v_next date;
  v_count integer := 0;
begin
  if v_cid is null then
    return 0;
  end if;
  v_today := public.couple_today(v_cid);
  for r in select * from public.calendar_events where couple_id = v_cid loop
    v_next := case when r.recurs_yearly
      then (r.event_date + ((extract(year from v_today)::integer - extract(year from r.event_date)::integer) * interval '1 year'))::date
      else r.event_date end;
    if r.recurs_yearly and v_next < v_today then
      v_next := (v_next + interval '1 year')::date;
    end if;
    if v_next >= v_today and v_next - v_today <= r.remind_days_before then
      perform public.notify_both(v_cid,
        case when r.kind in ('anniversary', 'relationship_start') then 'upcoming_anniversary' else 'memory_reminder' end,
        case when v_next = v_today then r.title || ' is today' else r.title || ' is in ' || (v_next - v_today) || ' day(s)' end,
        null, jsonb_build_object('event_id', r.id, 'date', v_next), 'evt:' || r.id || ':' || v_next);
      v_count := v_count + 1;
    end if;
  end loop;
  if exists (select 1 from public.memories m
             where m.couple_id = v_cid and extract(year from m.memory_date) < extract(year from v_today)
               and to_char(m.memory_date, 'MM-DD') = to_char(v_today, 'MM-DD')) then
    perform public.notify_both(v_cid, 'memory_reminder', 'On this day', 'You have memories from this day in past years.',
      '{}'::jsonb, 'otd:' || v_today);
    v_count := v_count + 1;
  end if;
  return v_count;
end;
$$;
