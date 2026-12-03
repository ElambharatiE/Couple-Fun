-- Hardening pass: tighter column grants, game-answer visibility, missing realtime tables.

-- Clients may only set content columns on messages; read_at / created_at are server-controlled.
revoke insert on public.messages from authenticated;
grant insert (id, couple_id, sender_id, kind, body, media_id, gif_url, reply_to_id) on public.messages to authenticated;

-- Call rows: only lifecycle columns can change after creation.
revoke insert, update on public.call_sessions from authenticated;
grant insert (id, couple_id, kind, initiated_by, status) on public.call_sessions to authenticated;
grant update (status, started_at, ended_at) on public.call_sessions to authenticated;

-- System-generated events (anniversary etc.) are managed by update_couple_details only.
drop policy calendar_update on public.calendar_events;
create policy calendar_update on public.calendar_events for update to authenticated
  using (public.is_couple_member(couple_id) and system_key is null)
  with check (public.is_couple_member(couple_id) and system_key is null);

-- Game answers: secrecy only matters where seeing a partner's answer would spoil your own.
--  * both_choose: partner's choice stays hidden until you have chosen too.
--  * predict: the answer is revealed once a guess exists; guesses and judgements are not secret.
--  * prompt: answers are plain shared content, visible to both partners.
create or replace function public.can_see_game_answer(p_session uuid, p_round smallint, p_role text, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_user = auth.uid() then true
    else coalesce((
      select case g.mode
        when 'both_choose' then exists (select 1 from public.game_answers a
          where a.session_id = p_session and a.round_index = p_round and a.user_id = auth.uid())
        when 'predict' then p_role <> 'answer' or exists (select 1 from public.game_answers a
          where a.session_id = p_session and a.round_index = p_round and a.role = 'guess')
        else true
      end
      from public.game_sessions s join public.games g on g.slug = s.game_slug
      where s.id = p_session
    ), false)
  end;
$$;
revoke all on function public.can_see_game_answer(uuid, smallint, text, uuid) from public, anon;
grant execute on function public.can_see_game_answer(uuid, smallint, text, uuid) to authenticated;

drop policy game_answers_select on public.game_answers;
create policy game_answers_select on public.game_answers for select to authenticated
  using (public.is_couple_member(couple_id) and public.can_see_game_answer(session_id, round_index, role, user_id));

-- Tables the UI subscribes to.
create trigger listen_sessions_updated_at before update on public.listen_sessions
  for each row execute function public.set_updated_at();
create trigger watch_sessions_updated_at before update on public.watch_sessions
  for each row execute function public.set_updated_at();
alter table public.calendar_events replica identity full;
alter publication supabase_realtime add table
  public.calendar_events, public.journal_entries, public.journal_media, public.memory_media,
  public.scrapbook_pages, public.scrapbook_items, public.drawings, public.playlists,
  public.couple_achievements, public.rewards, public.couple_activity;
