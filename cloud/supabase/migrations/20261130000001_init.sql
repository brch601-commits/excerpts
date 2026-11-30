-- Excerpts Cloud — database schema.
-- Applied by the "Set up cloud (Supabase)" GitHub workflow; or run it once in the SQL editor,
-- or with `supabase db push` if you use the CLI.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text not null default '',
  premium_until date,
  premium_source text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

drop policy if exists "profiles: own row" on public.profiles;
create policy "profiles: own row" on public.profiles
  for select using (auth.uid() = id);
drop policy if exists "profiles: update own name" on public.profiles;
create policy "profiles: update own name" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Clients may only change display_name; the plan columns are server-owned.
-- Trusted functions (webhook grants, code redemption) set excerpts.trusted first.
create or replace function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and auth.role() = 'authenticated' and coalesce(current_setting('excerpts.trusted', true), '') <> 'on' then
    new.premium_until := old.premium_until;
    new.premium_source := old.premium_source;
    new.email := old.email;
    new.id := old.id;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();

-- New auth user → profile row (name from the sign-up metadata when present).
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'display_name', new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''))
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_premium(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select premium_until >= current_date from public.profiles where id = uid), false);
$$;

-- ---------------------------------------------------------------- sync rows
-- One generic table: the phone owns the schema, the server keeps versions.
create table if not exists public.sync_rows (
  user_id uuid not null references auth.users (id) on delete cascade,
  table_name text not null,
  row_uuid text not null,
  data jsonb,
  updated_at timestamptz not null,          -- client version (last-write-wins)
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, table_name, row_uuid)
);
create index if not exists sync_rows_cursor on public.sync_rows (user_id, server_updated_at);
alter table public.sync_rows enable row level security;
drop policy if exists "sync_rows: own rows" on public.sync_rows;
create policy "sync_rows: own rows" on public.sync_rows
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Push: upsert each row unless the server already holds a newer version.
-- Returns the newer server versions so the client can apply them.
create or replace function public.sync_push(rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  r jsonb;
  accepted int := 0;
  rejected jsonb := '[]'::jsonb;
  existing public.sync_rows%rowtype;
  incoming_updated timestamptz;
  incoming_deleted boolean;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not public.is_premium(uid) then raise exception 'premium plan required for cloud sync'; end if;

  for r in select * from jsonb_array_elements(coalesce(rows, '[]'::jsonb)) loop
    incoming_updated := (r ->> 'updated_at')::timestamptz;
    incoming_deleted := coalesce((r ->> 'deleted')::boolean, false);

    select * into existing from public.sync_rows
      where user_id = uid and table_name = r ->> 'table_name' and row_uuid = r ->> 'row_uuid';

    if found and existing.updated_at > incoming_updated then
      rejected := rejected || jsonb_build_object(
        'table_name', existing.table_name, 'row_uuid', existing.row_uuid, 'data', existing.data,
        'updated_at', existing.updated_at, 'deleted_at', existing.deleted_at, 'server_updated_at', existing.server_updated_at);
      continue;
    end if;

    insert into public.sync_rows (user_id, table_name, row_uuid, data, updated_at, deleted_at, server_updated_at)
    values (uid, r ->> 'table_name', r ->> 'row_uuid',
            case when incoming_deleted then null else r -> 'data' end,
            incoming_updated,
            case when incoming_deleted then now() else null end,
            clock_timestamp())
    on conflict (user_id, table_name, row_uuid) do update
      set data = excluded.data,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          server_updated_at = clock_timestamp();
    accepted := accepted + 1;
  end loop;

  return jsonb_build_object('accepted', accepted, 'rejected', rejected);
end $$;

-- Pull: everything that changed on the server after the cursor, oldest first.
create or replace function public.sync_pull(since timestamptz, page_size int default 500)
returns setof public.sync_rows language sql stable security definer set search_path = public as $$
  select * from public.sync_rows
   where user_id = auth.uid()
     and public.is_premium(auth.uid())
     and server_updated_at > coalesce(since, '1970-01-01'::timestamptz)
   order by server_updated_at asc
   limit greatest(1, least(coalesce(page_size, 500), 1000));
$$;

-- ---------------------------------------------------------------- payments
create table if not exists public.payments (
  id bigserial primary key,
  user_id uuid references auth.users (id) on delete set null,
  provider text not null,
  reference text not null unique,
  amount numeric,
  currency text,
  months int not null default 3,
  status text not null default 'paid',
  raw jsonb,
  created_at timestamptz not null default now()
);
alter table public.payments enable row level security;
drop policy if exists "payments: own" on public.payments;
create policy "payments: own" on public.payments for select using (auth.uid() = user_id);

-- Extend a plan (called by the payment webhook with the service role key).
create or replace function public.grant_premium(uid uuid, add_months int, source text)
returns date language plpgsql security definer set search_path = public as $$
declare
  current_until date;
  new_until date;
begin
  select premium_until into current_until from public.profiles where id = uid;
  new_until := (greatest(coalesce(current_until, current_date), current_date) + (add_months || ' months')::interval)::date;
  perform set_config('excerpts.trusted', 'on', true);
  update public.profiles set premium_until = new_until, premium_source = source, updated_at = now() where id = uid;
  return new_until;
end $$;
revoke all on function public.grant_premium(uuid, int, text) from public, anon, authenticated;
grant execute on function public.grant_premium(uuid, int, text) to service_role;

-- ---------------------------------------------------------------- activation codes
-- The same EXC-YYYYMMDD-NNNN-SSSSSSSS codes as the offline edition, checked here.
create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;   -- no policies: clients cannot read it
create table if not exists public.redeemed_codes (code text primary key, user_id uuid, redeemed_at timestamptz default now());
alter table public.redeemed_codes enable row level security;

create or replace function public.redeem_activation_code(code text)
returns date language plpgsql security definer set search_path = public, extensions as $$
declare
  uid uuid := auth.uid();
  compact text;
  expiry_digits text;
  nonce text;
  sig text;
  secret text;
  expected text;
  expires date;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  compact := regexp_replace(upper(code), '[^A-Z0-9]', '', 'g');
  compact := regexp_replace(compact, '^EXC', '');
  if compact !~ '^[0-9]{8}[A-Z0-9]{4}[A-F0-9]{8}$' then raise exception 'That code is not in the right format.'; end if;
  expiry_digits := substr(compact, 1, 8);
  nonce := substr(compact, 9, 4);
  sig := substr(compact, 13, 8);
  select value into secret from public.app_config where key = 'activation_secret';
  if secret is null then raise exception 'Activation codes are not set up on the server.'; end if;
  expected := upper(substr(encode(digest(secret || '|' || expiry_digits || '|' || nonce, 'sha256'), 'hex'), 1, 8));
  if sig <> expected then raise exception 'This code is not valid.'; end if;
  expires := to_date(expiry_digits, 'YYYYMMDD');
  if expires < current_date then raise exception 'This code has already expired.'; end if;
  if exists (select 1 from public.redeemed_codes where redeemed_codes.code = compact and user_id <> uid) then
    raise exception 'This code was already used by another account.';
  end if;
  insert into public.redeemed_codes (code, user_id) values (compact, uid) on conflict (code) do nothing;
  perform set_config('excerpts.trusted', 'on', true);
  update public.profiles
     set premium_until = greatest(coalesce(premium_until, current_date), expires), premium_source = 'code', updated_at = now()
   where id = uid;
  return (select premium_until from public.profiles where id = uid);
end $$;

-- ---------------------------------------------------------------- account deletion
create or replace function public.delete_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated'; end if;
  delete from storage.objects where bucket_id = 'media' and (storage.foldername(name))[1] = uid::text;
  delete from auth.users where id = uid;   -- cascades to profiles, sync_rows, payments
end $$;

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "media: own folder read" on storage.objects;
create policy "media: own folder read" on storage.objects
  for select to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "media: own folder write" on storage.objects;
create policy "media: own folder write" on storage.objects
  for insert to authenticated with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text and public.is_premium(auth.uid()));
drop policy if exists "media: own folder update" on storage.objects;
create policy "media: own folder update" on storage.objects
  for update to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "media: own folder delete" on storage.objects;
create policy "media: own folder delete" on storage.objects
  for delete to authenticated using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------- grants
grant usage on schema public to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.sync_rows to authenticated;
grant select on public.payments to authenticated;
grant execute on function public.sync_push(jsonb) to authenticated;
grant execute on function public.sync_pull(timestamptz, int) to authenticated;
grant execute on function public.redeem_activation_code(text) to authenticated;
grant execute on function public.delete_account() to authenticated;
grant execute on function public.is_premium(uuid) to authenticated;
