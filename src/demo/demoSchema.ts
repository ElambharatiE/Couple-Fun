/** Demo-only database objects, installed after the Supabase stubs and before the project's real migrations. */
export const DEMO_SCHEMA_SQL = `
create schema demo;

alter table auth.users
  add column phone text,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now(),
  add column email_confirmed_at timestamptz default now(),
  add column last_sign_in_at timestamptz;
create unique index demo_users_email_key on auth.users (lower(email));
create unique index demo_users_phone_key on auth.users (phone) where phone is not null;

create table demo.credentials (
  user_id uuid primary key references auth.users (id) on delete cascade,
  salt text not null,
  hash text not null
);

create table demo.meta (key text primary key, value text not null);

create table demo.change_log (
  id bigserial primary key,
  tbl text not null,
  op text not null,
  new_row jsonb,
  old_row jsonb
);

create unique index demo_storage_objects_key on storage.objects (bucket_id, name);

-- Captures row changes of published tables so the demo realtime hub can replay them as postgres_changes.
create function demo.log_change() returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  if tg_op = 'INSERT' then
    insert into demo.change_log (tbl, op, new_row) values (tg_table_name, tg_op, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    insert into demo.change_log (tbl, op, new_row, old_row) values (tg_table_name, tg_op, to_jsonb(new), to_jsonb(old));
  else
    insert into demo.change_log (tbl, op, old_row) values (tg_table_name, tg_op, to_jsonb(old));
  end if;
  return null;
end;
$$;
`

/** Installs the change-log trigger on every table of the realtime publication. */
export const INSTALL_CHANGE_TRIGGERS_SQL = `
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_publication_tables where pubname = 'supabase_realtime' loop
    execute format(
      'create trigger demo_change_log after insert or update or delete on %I.%I for each row execute function demo.log_change()',
      r.schemaname, r.tablename);
  end loop;
end
$$;
`
