-- True Lover — Row Level Security. A user can only reach their own account data and the
-- shared data of the couple they are an active member of. Writes to points, rewards
-- workflow, games, streaks and AI results are possible ONLY through the RPCs.

create or replace function public.topic_couple_id(p_topic text) returns uuid
language sql immutable set search_path = '' as $$
  select case when split_part(p_topic, ':', 2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_topic, ':', 2)::uuid else null end;
$$;

do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Profiles --------------------------------------------------------------------------------
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or id = public.partner_id());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy profile_private_select on public.profile_private for select to authenticated
  using (user_id = auth.uid()
         or (user_id = public.partner_id()
             and exists (select 1 from public.profiles p where p.id = user_id and p.profile_visibility = 'partner_full')));
create policy profile_private_insert on public.profile_private for insert to authenticated
  with check (user_id = auth.uid());
create policy profile_private_update on public.profile_private for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy profile_private_delete on public.profile_private for delete to authenticated
  using (user_id = auth.uid());

create policy user_blocks_select on public.user_blocks for select to authenticated using (blocker_id = auth.uid());
create policy user_blocks_insert on public.user_blocks for insert to authenticated
  with check (blocker_id = auth.uid() and blocked_id = public.partner_id());
create policy user_blocks_delete on public.user_blocks for delete to authenticated using (blocker_id = auth.uid());

create policy reports_select on public.reports for select to authenticated using (reporter_id = auth.uid());
create policy reports_insert on public.reports for insert to authenticated
  with check (reporter_id = auth.uid() and reported_user_id = public.partner_id());

-- Couples (read-only for clients; all changes go through RPCs) ---------------------------------
create policy couples_select on public.couples for select to authenticated using (public.is_member_of(id));
create policy couple_members_select on public.couple_members for select to authenticated
  using (public.is_member_of(couple_id));

create policy love_points_select on public.love_points for select to authenticated using (public.is_couple_member(couple_id));
create policy love_streaks_select on public.love_streaks for select to authenticated using (public.is_couple_member(couple_id));
create policy point_transactions_select on public.point_transactions for select to authenticated using (public.is_couple_member(couple_id));
create policy couple_activity_select on public.couple_activity for select to authenticated using (public.is_couple_member(couple_id));
create policy couple_achievements_select on public.couple_achievements for select to authenticated using (public.is_couple_member(couple_id));
create policy subscriptions_select on public.subscriptions for select to authenticated using (public.is_couple_member(couple_id));

-- Media + chat --------------------------------------------------------------------------------------
create policy media_select on public.media for select to authenticated using (public.is_couple_member(couple_id));
create policy media_insert on public.media for insert to authenticated
  with check (public.is_couple_member(couple_id) and uploader_id = auth.uid()
              and split_part(path, '/', 2) = auth.uid()::text);
create policy media_delete on public.media for delete to authenticated
  using (public.is_couple_member(couple_id) and uploader_id = auth.uid());

create policy messages_select on public.messages for select to authenticated using (public.is_couple_member(couple_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (public.is_couple_member(couple_id) and sender_id = auth.uid());
create policy messages_update on public.messages for update to authenticated
  using (public.is_couple_member(couple_id) and sender_id = auth.uid())
  with check (public.is_couple_member(couple_id) and sender_id = auth.uid());

create policy reactions_select on public.message_reactions for select to authenticated using (public.is_couple_member(couple_id));
create policy reactions_insert on public.message_reactions for insert to authenticated
  with check (public.is_couple_member(couple_id) and user_id = auth.uid());
create policy reactions_delete on public.message_reactions for delete to authenticated
  using (public.is_couple_member(couple_id) and user_id = auth.uid());

-- Catalog tables (read-only, authenticated) --------------------------------------------------------
create policy games_select on public.games for select to authenticated using (true);
create policy game_questions_select on public.game_questions for select to authenticated using (true);
create policy challenges_select on public.challenges for select to authenticated using (true);
create policy achievements_select on public.achievements for select to authenticated using (true);

-- Games / challenges -----------------------------------------------------------------------------------
create policy game_sessions_select on public.game_sessions for select to authenticated using (public.is_couple_member(couple_id));
create policy game_answers_select on public.game_answers for select to authenticated
  using (public.is_couple_member(couple_id) and (user_id = auth.uid() or public.has_participated(session_id, round_index)));
create policy daily_challenges_select on public.couple_daily_challenges for select to authenticated using (public.is_couple_member(couple_id));
create policy challenge_completions_select on public.challenge_completions for select to authenticated using (public.is_couple_member(couple_id));

-- Rewards ----------------------------------------------------------------------------------------------------
create policy rewards_select on public.rewards for select to authenticated using (public.is_couple_member(couple_id));
create policy rewards_insert on public.rewards for insert to authenticated
  with check (public.is_couple_member(couple_id) and created_by = auth.uid() and not is_default);
create policy rewards_update on public.rewards for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));
create policy rewards_delete on public.rewards for delete to authenticated
  using (public.is_couple_member(couple_id) and not is_default);
create policy redemptions_select on public.reward_redemptions for select to authenticated using (public.is_couple_member(couple_id));

-- Wishlist --------------------------------------------------------------------------------------------------------
create policy wishlist_select on public.wishlist_items for select to authenticated
  using (public.is_couple_member(couple_id) and (owner_id = auth.uid() or visibility = 'shared'));
create policy wishlist_insert on public.wishlist_items for insert to authenticated
  with check (public.is_couple_member(couple_id) and owner_id = auth.uid());
create policy wishlist_update on public.wishlist_items for update to authenticated
  using (public.is_couple_member(couple_id) and owner_id = auth.uid())
  with check (public.is_couple_member(couple_id) and owner_id = auth.uid());
create policy wishlist_delete on public.wishlist_items for delete to authenticated
  using (public.is_couple_member(couple_id) and owner_id = auth.uid());

create policy claims_select on public.wishlist_item_claims for select to authenticated using (public.can_see_claim(item_id));
create policy claims_insert on public.wishlist_item_claims for insert to authenticated
  with check (claimed_by = auth.uid() and public.is_couple_member(couple_id) and public.can_claim_item(item_id));
create policy claims_update on public.wishlist_item_claims for update to authenticated
  using (claimed_by = auth.uid() and public.is_couple_member(couple_id))
  with check (claimed_by = auth.uid() and public.is_couple_member(couple_id));
create policy claims_delete on public.wishlist_item_claims for delete to authenticated
  using (claimed_by = auth.uid() and public.is_couple_member(couple_id));

-- Memories / calendar / journal -----------------------------------------------------------------------------------
create policy memories_select on public.memories for select to authenticated using (public.is_couple_member(couple_id));
create policy memories_insert on public.memories for insert to authenticated
  with check (public.is_couple_member(couple_id) and created_by = auth.uid());
create policy memories_update on public.memories for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));
create policy memories_delete on public.memories for delete to authenticated
  using (public.is_couple_member(couple_id) and created_by = auth.uid());

create policy memory_media_select on public.memory_media for select to authenticated using (public.is_couple_member(couple_id));
create policy memory_media_insert on public.memory_media for insert to authenticated with check (public.is_couple_member(couple_id));
create policy memory_media_delete on public.memory_media for delete to authenticated using (public.is_couple_member(couple_id));

create policy calendar_select on public.calendar_events for select to authenticated using (public.is_couple_member(couple_id));
create policy calendar_insert on public.calendar_events for insert to authenticated
  with check (public.is_couple_member(couple_id) and created_by = auth.uid() and system_key is null);
create policy calendar_update on public.calendar_events for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));
create policy calendar_delete on public.calendar_events for delete to authenticated
  using (public.is_couple_member(couple_id) and system_key is null);

create policy journal_select on public.journal_entries for select to authenticated
  using (public.is_couple_member(couple_id) and (visibility = 'shared' or author_id = auth.uid()));
create policy journal_insert on public.journal_entries for insert to authenticated
  with check (public.is_couple_member(couple_id) and author_id = auth.uid());
create policy journal_update on public.journal_entries for update to authenticated
  using (public.is_couple_member(couple_id) and author_id = auth.uid())
  with check (public.is_couple_member(couple_id) and author_id = auth.uid());
create policy journal_delete on public.journal_entries for delete to authenticated
  using (public.is_couple_member(couple_id) and author_id = auth.uid());

create policy journal_media_select on public.journal_media for select to authenticated using (public.can_read_journal(journal_id));
create policy journal_media_insert on public.journal_media for insert to authenticated
  with check (public.is_couple_member(couple_id)
              and exists (select 1 from public.journal_entries j where j.id = journal_id and j.author_id = auth.uid()));
create policy journal_media_delete on public.journal_media for delete to authenticated
  using (public.is_couple_member(couple_id)
         and exists (select 1 from public.journal_entries j where j.id = journal_id and j.author_id = auth.uid()));

-- Drawings / scrapbook -------------------------------------------------------------------------------------------------------
create policy drawings_select on public.drawings for select to authenticated using (public.is_couple_member(couple_id));
create policy drawings_delete on public.drawings for delete to authenticated
  using (public.is_couple_member(couple_id) and created_by = auth.uid());
create policy drawing_sessions_select on public.drawing_sessions for select to authenticated using (public.is_couple_member(couple_id));
create policy drawing_sessions_insert on public.drawing_sessions for insert to authenticated
  with check (public.is_couple_member(couple_id) and created_by = auth.uid());
create policy drawing_sessions_update on public.drawing_sessions for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));
create policy drawing_sessions_delete on public.drawing_sessions for delete to authenticated using (public.is_couple_member(couple_id));

create policy scrapbook_pages_select on public.scrapbook_pages for select to authenticated using (public.is_couple_member(couple_id));
create policy scrapbook_pages_insert on public.scrapbook_pages for insert to authenticated
  with check (public.is_couple_member(couple_id) and created_by = auth.uid());
create policy scrapbook_pages_update on public.scrapbook_pages for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));
create policy scrapbook_pages_delete on public.scrapbook_pages for delete to authenticated using (public.is_couple_member(couple_id));

create policy scrapbook_items_select on public.scrapbook_items for select to authenticated using (public.is_couple_member(couple_id));
create policy scrapbook_items_insert on public.scrapbook_items for insert to authenticated
  with check (public.is_couple_member(couple_id) and created_by = auth.uid());
create policy scrapbook_items_update on public.scrapbook_items for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));
create policy scrapbook_items_delete on public.scrapbook_items for delete to authenticated using (public.is_couple_member(couple_id));

-- Listen / watch / calls ----------------------------------------------------------------------------------------------------------
create policy playlists_select on public.playlists for select to authenticated using (public.is_couple_member(couple_id));
create policy playlists_insert on public.playlists for insert to authenticated
  with check (public.is_couple_member(couple_id) and created_by = auth.uid());
create policy playlists_update on public.playlists for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));
create policy playlists_delete on public.playlists for delete to authenticated using (public.is_couple_member(couple_id));

create policy playlist_items_select on public.playlist_items for select to authenticated using (public.is_couple_member(couple_id));
create policy playlist_items_insert on public.playlist_items for insert to authenticated
  with check (public.is_couple_member(couple_id) and added_by = auth.uid());
create policy playlist_items_update on public.playlist_items for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));
create policy playlist_items_delete on public.playlist_items for delete to authenticated using (public.is_couple_member(couple_id));

create policy listen_sessions_select on public.listen_sessions for select to authenticated using (public.is_couple_member(couple_id));
create policy listen_sessions_insert on public.listen_sessions for insert to authenticated
  with check (public.is_couple_member(couple_id) and updated_by = auth.uid());
create policy listen_sessions_update on public.listen_sessions for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id) and updated_by = auth.uid());

create policy watch_sessions_select on public.watch_sessions for select to authenticated using (public.is_couple_member(couple_id));
create policy watch_sessions_insert on public.watch_sessions for insert to authenticated
  with check (public.is_couple_member(couple_id) and created_by = auth.uid());
create policy watch_sessions_update on public.watch_sessions for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id) and updated_by = auth.uid());
create policy watch_sessions_delete on public.watch_sessions for delete to authenticated using (public.is_couple_member(couple_id));

create policy call_sessions_select on public.call_sessions for select to authenticated using (public.is_couple_member(couple_id));
create policy call_sessions_insert on public.call_sessions for insert to authenticated
  with check (public.is_couple_member(couple_id) and initiated_by = auth.uid());
create policy call_sessions_update on public.call_sessions for update to authenticated
  using (public.is_couple_member(couple_id)) with check (public.is_couple_member(couple_id));

-- Notifications ----------------------------------------------------------------------------------------------------------------------
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_delete on public.notifications for delete to authenticated using (user_id = auth.uid());

-- AI mediator ---------------------------------------------------------------------------------------------------------------------------
create policy ai_sessions_select on public.ai_sessions for select to authenticated using (public.is_couple_member(couple_id));
create policy ai_statements_select on public.ai_session_statements for select to authenticated
  using (public.is_couple_member(couple_id) and (user_id = auth.uid() or public.statements_complete(session_id)));
create policy ai_votes_select on public.ai_solution_votes for select to authenticated
  using (public.is_couple_member(couple_id) and (user_id = auth.uid() or public.votes_complete(session_id)));
create policy ai_agreements_select on public.ai_agreements for select to authenticated using (public.is_couple_member(couple_id));
-- ai_usage and rate_limits: RLS enabled with no policies => inaccessible to clients.
