-- True Lover — privileges, storage buckets/policies and Realtime configuration.

-- ---------------------------------------------------------------------------
-- Table and function privileges (RLS is the gate, grants are the first fence)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Read access for client-visible tables (rows are further limited by RLS).
grant select on
  public.profiles, public.profile_private, public.user_blocks, public.reports,
  public.couples, public.couple_members, public.love_points, public.point_transactions,
  public.love_streaks, public.couple_activity, public.media, public.messages,
  public.message_reactions, public.games, public.game_questions, public.game_sessions,
  public.game_answers, public.challenges, public.couple_daily_challenges,
  public.challenge_completions, public.rewards, public.reward_redemptions,
  public.wishlist_items, public.wishlist_item_claims, public.memories, public.memory_media,
  public.calendar_events, public.journal_entries, public.journal_media, public.drawings,
  public.drawing_sessions, public.scrapbook_pages, public.scrapbook_items, public.playlists,
  public.playlist_items, public.listen_sessions, public.watch_sessions, public.call_sessions,
  public.notifications, public.achievements, public.couple_achievements, public.ai_sessions,
  public.ai_session_statements, public.ai_solution_votes, public.ai_agreements,
  public.subscriptions
  to authenticated;

-- Direct writes (everything else is RPC-only).
grant update (display_name, username, avatar_path, theme, show_online_status, read_receipts,
              profile_visibility, media_auto_download, notification_prefs, onboarding_completed_at)
  on public.profiles to authenticated;
grant insert, update, delete on public.profile_private to authenticated;
grant insert, delete on public.user_blocks to authenticated;
grant insert on public.reports to authenticated;
grant insert, delete on public.media to authenticated;
grant insert on public.messages to authenticated;
grant update (body, deleted_at) on public.messages to authenticated;
grant insert, delete on public.message_reactions to authenticated;
grant insert, update, delete on public.rewards to authenticated;
grant insert, update, delete on public.wishlist_items to authenticated;
grant insert, update, delete on public.wishlist_item_claims to authenticated;
grant insert, update, delete on public.memories to authenticated;
grant insert, delete on public.memory_media to authenticated;
grant insert, update, delete on public.calendar_events to authenticated;
grant insert, update, delete on public.journal_entries to authenticated;
grant insert, delete on public.journal_media to authenticated;
grant delete on public.drawings to authenticated;
grant insert, update, delete on public.drawing_sessions to authenticated;
grant insert, update, delete on public.scrapbook_pages to authenticated;
grant insert, update, delete on public.scrapbook_items to authenticated;
grant insert, update, delete on public.playlists to authenticated;
grant insert, update, delete on public.playlist_items to authenticated;
grant insert, update on public.listen_sessions to authenticated;
grant insert, update, delete on public.watch_sessions to authenticated;
grant insert, update on public.call_sessions to authenticated;
grant update (read_at), delete on public.notifications to authenticated;

-- Helper predicates used inside policies.
grant execute on function
  public.current_couple_id(), public.is_couple_member(uuid), public.is_member_of(uuid),
  public.partner_id(), public.is_partner_of(uuid), public.has_participated(uuid, smallint),
  public.statements_complete(uuid), public.votes_complete(uuid), public.can_read_journal(uuid),
  public.can_see_claim(uuid), public.can_claim_item(uuid), public.storage_couple_id(text),
  public.topic_couple_id(text), public.couple_level(integer), public.valid_timezone(text)
  to authenticated;

-- Client-callable RPCs.
grant execute on function
  public.create_couple(text), public.join_couple(text), public.update_couple_details(jsonb),
  public.disconnect_couple(text), public.touch_presence(), public.mark_messages_read(),
  public.get_or_create_daily_challenge(), public.complete_daily_challenge(uuid, text),
  public.streak_summary(), public.request_reward(uuid), public.respond_redemption(uuid, text),
  public.complete_redemption(uuid), public.cancel_redemption(uuid),
  public.start_game_session(text), public.submit_game_answer(uuid, integer, text, text),
  public.complete_game_session(uuid), public.create_mediator_session(text),
  public.submit_mediator_statement(uuid, text, text, text), public.vote_ai_solution(uuid, text),
  public.close_mediator_session(uuid), public.save_drawing(uuid, text, uuid),
  public.refresh_reminders()
  to authenticated;

-- Signup needs to check username availability before an account exists.
grant execute on function public.is_username_available(text) to anon, authenticated;

-- Edge Functions (service role) rate-limit AI calls with the shared limiter.
grant execute on function public.check_rate_limit(uuid, text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Storage: private buckets, couple-scoped object policies
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('couple-media', 'couple-media', false, 52428800, array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm', 'video/quicktime',
    'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav']),
  ('avatars', 'avatars', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- couple-media object path: {couple_id}/{uploader_user_id}/{uuid}.{ext}
create policy "couple media read" on storage.objects for select to authenticated
  using (bucket_id = 'couple-media' and public.is_couple_member(public.storage_couple_id(name)));
create policy "couple media upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'couple-media'
              and public.is_couple_member(public.storage_couple_id(name))
              and split_part(name, '/', 2) = auth.uid()::text);
create policy "couple media delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'couple-media'
         and public.is_couple_member(public.storage_couple_id(name))
         and split_part(name, '/', 2) = auth.uid()::text);

-- avatars object path: {user_id}/{file}; readable by the owner and their partner only.
create policy "avatars read" on storage.objects for select to authenticated
  using (bucket_id = 'avatars'
         and (public.storage_couple_id(name) = auth.uid() or public.is_partner_of(public.storage_couple_id(name))));
create policy "avatars upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.storage_couple_id(name) = auth.uid());
create policy "avatars update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and public.storage_couple_id(name) = auth.uid())
  with check (bucket_id = 'avatars' and public.storage_couple_id(name) = auth.uid());
create policy "avatars delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and public.storage_couple_id(name) = auth.uid());

-- ---------------------------------------------------------------------------
-- Realtime
-- Private channels are named `couple:{couple_id}[:suffix]`. Authorization rules on
-- realtime.messages restrict broadcast/presence to the members of that couple.
-- ---------------------------------------------------------------------------
create policy "couple members read channel" on realtime.messages for select to authenticated
  using (public.is_couple_member(public.topic_couple_id(realtime.topic())));
create policy "couple members write channel" on realtime.messages for insert to authenticated
  with check (public.is_couple_member(public.topic_couple_id(realtime.topic())));

alter table public.message_reactions replica identity full;
alter table public.messages replica identity full;
alter table public.game_answers replica identity full;

alter publication supabase_realtime add table
  public.messages, public.message_reactions, public.notifications,
  public.game_sessions, public.game_answers, public.couple_daily_challenges,
  public.challenge_completions, public.love_points, public.point_transactions,
  public.reward_redemptions, public.wishlist_items, public.wishlist_item_claims,
  public.memories, public.listen_sessions, public.playlist_items, public.watch_sessions,
  public.call_sessions, public.ai_sessions, public.ai_session_statements,
  public.ai_solution_votes, public.ai_agreements, public.drawing_sessions,
  public.couples, public.couple_members, public.love_streaks;
