-- Excerpts Cloud — accountability partners, joint lists, journal video.
-- Run after 20261130000001_init.sql (the "Set up cloud" workflow does this; or SQL Editor → paste → Run).

-- ---------------------------------------------------------------- pairs & links
-- A pair is two accounts; a link is what one of them grants the other.
--   level 1  see the share of the day's tasks done
--   level 2  + see the task list
--   level 3  + tick tasks off
--   level 4  + a joint list whose tasks appear in both to-do lists
create table if not exists public.partner_pairs (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users (id) on delete cascade,
  user_b uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_a, user_b),
  check (user_a < user_b)
);

create table if not exists public.partner_links (
  owner_id uuid not null references auth.users (id) on delete cascade,
  partner_id uuid not null references auth.users (id) on delete cascade,
  pair_id uuid not null references public.partner_pairs (id) on delete cascade,
  level int not null default 2 check (level between 1 and 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, partner_id),
  check (owner_id <> partner_id)
);
create index if not exists partner_links_partner on public.partner_links (partner_id);

create table if not exists public.partner_invites (
  code text primary key,
  inviter_id uuid not null references auth.users (id) on delete cascade,
  invitee_email text,
  level int not null default 2 check (level between 1 and 4),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'cancelled')),
  accepted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index if not exists partner_invites_email on public.partner_invites (lower(invitee_email));

alter table public.partner_pairs enable row level security;
alter table public.partner_links enable row level security;
alter table public.partner_invites enable row level security;
-- All access goes through the functions below (security definer); no direct policies needed,
-- but members may read their own rows for debugging.
drop policy if exists "links: mine" on public.partner_links;
create policy "links: mine" on public.partner_links for select using (auth.uid() in (owner_id, partner_id));
drop policy if exists "pairs: mine" on public.partner_pairs;
create policy "pairs: mine" on public.partner_pairs for select using (auth.uid() in (user_a, user_b));
drop policy if exists "invites: mine" on public.partner_invites;
create policy "invites: mine" on public.partner_invites for select using (auth.uid() = inviter_id);

create or replace function public.is_pair_member(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.partner_pairs where id = p and auth.uid() in (user_a, user_b));
$$;

-- ---------------------------------------------------------------- joint rows
-- Rows shared by a pair (joint tasks). Same shape as sync_rows, keyed by pair.
create table if not exists public.joint_rows (
  pair_id uuid not null references public.partner_pairs (id) on delete cascade,
  table_name text not null,
  row_uuid text not null,
  data jsonb,
  updated_at timestamptz not null,
  deleted_at timestamptz,
  server_updated_at timestamptz not null default now(),
  author_id uuid,
  primary key (pair_id, table_name, row_uuid)
);
create index if not exists joint_rows_cursor on public.joint_rows (pair_id, server_updated_at);
alter table public.joint_rows enable row level security;
drop policy if exists "joint: members" on public.joint_rows;
create policy "joint: members" on public.joint_rows for all
  using (public.is_pair_member(pair_id)) with check (public.is_pair_member(pair_id));

-- ---------------------------------------------------------------- helpers
create or replace function public.partner_display(uid uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(display_name, ''), split_part(email, '@', 1), 'Partner') from public.profiles where id = uid;
$$;

create or replace function public.random_code(len int default 8)
returns text language plpgsql as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text := '';
  i int;
begin
  for i in 1..len loop
    result := result || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  return result;
end $$;

-- ---------------------------------------------------------------- invites
-- Create an invite: by email (the other person sees it in their app) and/or as a code/QR.
create or replace function public.partner_create_invite(email_to text default null, grant_level int default 2)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  new_code text;
  lvl int := greatest(1, least(coalesce(grant_level, 2), 4));
  target uuid;
  normalized text := nullif(lower(trim(coalesce(email_to, ''))), '');
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not public.is_premium(uid) then raise exception 'Accountability partners are part of the Plus plan.'; end if;
  if normalized is not null and normalized = (select lower(email) from public.profiles where id = uid) then
    raise exception 'That is your own email address.';
  end if;
  if normalized is not null then
    select id into target from public.profiles where lower(email) = normalized;
    if target is not null and exists (select 1 from public.partner_links where owner_id = uid and partner_id = target) then
      raise exception 'You are already partners.';
    end if;
  end if;
  -- One open invite per (inviter, email); refresh it instead of piling up.
  update public.partner_invites set status = 'cancelled'
   where inviter_id = uid and status = 'pending' and invitee_email is not distinct from normalized;
  loop
    new_code := public.random_code(8);
    exit when not exists (select 1 from public.partner_invites i where i.code = new_code);
  end loop;
  insert into public.partner_invites (code, inviter_id, invitee_email, level)
  values (new_code, uid, normalized, lvl);
  return jsonb_build_object('code', new_code, 'level', lvl, 'invitee_email', normalized, 'expires_at', now() + interval '7 days',
                            'invitee_known', target is not null);
end $$;

-- Invites waiting for me (by my email) — shown in the Partners screen.
create or replace function public.partner_my_invites()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', i.code, 'level', i.level, 'from_name', public.partner_display(i.inviter_id),
           'from_email', (select email from public.profiles where id = i.inviter_id), 'created_at', i.created_at)
         order by i.created_at desc), '[]'::jsonb)
    from public.partner_invites i
   where i.status = 'pending' and i.expires_at > now()
     and i.invitee_email = (select lower(email) from public.profiles where id = auth.uid());
$$;

-- Accept a code (typed, scanned, or from the invites list). The acceptor chooses what the
-- inviter may see of *their* tasks (grant_level); the inviter's choice is on the invite.
create or replace function public.partner_accept_invite(invite_code text, grant_level int default 2)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  inv public.partner_invites%rowtype;
  a uuid; b uuid; pid uuid;
  lvl int := greatest(1, least(coalesce(grant_level, 2), 4));
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not public.is_premium(uid) then raise exception 'Accountability partners are part of the Plus plan.'; end if;
  select * into inv from public.partner_invites i where i.code = upper(regexp_replace(invite_code, '[^A-Za-z0-9]', '', 'g'));
  if not found then raise exception 'That code does not exist.'; end if;
  if inv.status <> 'pending' then raise exception 'That code has already been used.'; end if;
  if inv.expires_at < now() then raise exception 'That code has expired — ask for a new one.'; end if;
  if inv.inviter_id = uid then raise exception 'That is your own code.'; end if;
  if inv.invitee_email is not null and inv.invitee_email <> (select lower(email) from public.profiles where id = uid) then
    raise exception 'This invite was sent to a different email address.';
  end if;
  a := least(inv.inviter_id, uid); b := greatest(inv.inviter_id, uid);
  insert into public.partner_pairs (user_a, user_b) values (a, b)
    on conflict (user_a, user_b) do update set user_a = excluded.user_a
    returning id into pid;
  -- inviter → acceptor: what the acceptor may see of the inviter's tasks
  insert into public.partner_links (owner_id, partner_id, pair_id, level) values (inv.inviter_id, uid, pid, inv.level)
    on conflict (owner_id, partner_id) do update set level = excluded.level, updated_at = now();
  -- acceptor → inviter
  insert into public.partner_links (owner_id, partner_id, pair_id, level) values (uid, inv.inviter_id, pid, lvl)
    on conflict (owner_id, partner_id) do update set level = excluded.level, updated_at = now();
  update public.partner_invites i set status = 'accepted', accepted_by = uid where i.code = inv.code;
  return jsonb_build_object('pair_id', pid, 'partner_id', inv.inviter_id, 'partner_name', public.partner_display(inv.inviter_id));
end $$;

-- ---------------------------------------------------------------- partners
create or replace function public.partner_list()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'partner_id', l.partner_id,
           'pair_id', l.pair_id,
           'name', public.partner_display(l.partner_id),
           'email', (select email from public.profiles where id = l.partner_id),
           'i_grant', l.level,
           'they_grant', coalesce((select level from public.partner_links r where r.owner_id = l.partner_id and r.partner_id = l.owner_id), 0),
           'since', l.created_at)
         order by l.created_at), '[]'::jsonb)
    from public.partner_links l
   where l.owner_id = auth.uid();
$$;

create or replace function public.partner_set_level(partner uuid, grant_level int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  update public.partner_links set level = greatest(1, least(grant_level, 4)), updated_at = now()
   where owner_id = auth.uid() and partner_id = partner;
  if not found then raise exception 'Not your partner.'; end if;
end $$;

create or replace function public.partner_remove(partner uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select pair_id into pid from public.partner_links where owner_id = auth.uid() and partner_id = partner;
  delete from public.partner_links where (owner_id = auth.uid() and partner_id = partner) or (owner_id = partner and partner_id = auth.uid());
  if pid is not null then delete from public.partner_pairs where id = pid; end if;   -- cascades joint rows
end $$;

-- What I may see of a partner's day, by the level they granted me.
create or replace function public.partner_day(owner uuid, day date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  lvl int;
  total int; done int;
  tasks jsonb := null;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select level into lvl from public.partner_links where owner_id = partner_day.owner and partner_id = uid;
  if lvl is null then raise exception 'Not your partner.'; end if;

  select count(*), count(*) filter (where (data ->> 'is_completed')::int = 1)
    into total, done
    from public.sync_rows r
   where r.user_id = partner_day.owner and r.table_name = 'tasks' and r.deleted_at is null
     and r.data ->> 'date' = to_char(day, 'YYYY-MM-DD')
     and coalesce((r.data ->> 'shared_with_partner')::int, 0) = 1
     and coalesce(r.data ->> 'joint_pair_id', '') = '';

  if lvl >= 2 then
    select coalesce(jsonb_agg(jsonb_build_object(
             'uuid', r.row_uuid,
             'title', r.data ->> 'title',
             'is_completed', coalesce((r.data ->> 'is_completed')::int, 0),
             'completed_at', r.data ->> 'completed_at',
             'completed_by', r.data ->> 'completed_by',
             'allocated_seconds', coalesce((r.data ->> 'allocated_seconds')::int, 0),
             'time_spent_seconds', coalesce((r.data ->> 'time_spent_seconds')::int, 0),
             'overtime_seconds', coalesce((r.data ->> 'overtime_seconds')::int, 0),
             'reminder_at', r.data ->> 'reminder_at',
             'sort_order', coalesce((r.data ->> 'sort_order')::int, 0))
           order by coalesce((r.data ->> 'sort_order')::int, 0), r.data ->> 'created_at'), '[]'::jsonb)
      into tasks
      from public.sync_rows r
     where r.user_id = partner_day.owner and r.table_name = 'tasks' and r.deleted_at is null
       and r.data ->> 'date' = to_char(day, 'YYYY-MM-DD')
       and coalesce((r.data ->> 'shared_with_partner')::int, 0) = 1
       and coalesce(r.data ->> 'joint_pair_id', '') = '';
  end if;

  return jsonb_build_object('level', lvl, 'day', to_char(day, 'YYYY-MM-DD'), 'total', total, 'done', done,
                            'pct', case when total = 0 then null else round(100.0 * done / total) end,
                            'tasks', tasks, 'name', public.partner_display(partner_day.owner));
end $$;

-- Shares done per day over a range (level ≥ 1): for the partner's week strip.
create or replace function public.partner_range(owner uuid, from_day date, to_day date)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when (select level from public.partner_links where owner_id = partner_range.owner and partner_id = auth.uid()) is null
         then null
         else coalesce((
           select jsonb_agg(jsonb_build_object('day', d.day, 'total', d.total, 'done', d.done) order by d.day)
             from (
               select r.data ->> 'date' as day, count(*) as total,
                      count(*) filter (where (r.data ->> 'is_completed')::int = 1) as done
                 from public.sync_rows r
                where r.user_id = partner_range.owner and r.table_name = 'tasks' and r.deleted_at is null
                  and r.data ->> 'date' between to_char(from_day, 'YYYY-MM-DD') and to_char(to_day, 'YYYY-MM-DD')
                  and coalesce((r.data ->> 'shared_with_partner')::int, 0) = 1
                  and coalesce(r.data ->> 'joint_pair_id', '') = ''
                group by r.data ->> 'date') d), '[]'::jsonb)
         end;
$$;

-- Tick (or untick) a partner's task — level ≥ 3. Writes into their sync row so their phone pulls it.
create or replace function public.partner_complete_task(owner uuid, task_uuid text, completed boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  lvl int;
  me text;
  r public.sync_rows%rowtype;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select level into lvl from public.partner_links where owner_id = partner_complete_task.owner and partner_id = uid;
  if lvl is null or lvl < 3 then raise exception 'Your partner has not allowed you to tick their tasks.'; end if;
  select * into r from public.sync_rows where user_id = owner and table_name = 'tasks' and row_uuid = task_uuid and deleted_at is null;
  if not found then raise exception 'That task no longer exists.'; end if;
  if coalesce((r.data ->> 'shared_with_partner')::int, 0) <> 1 then raise exception 'That task is not shared with you.'; end if;
  me := public.partner_display(uid);
  update public.sync_rows
     set data = data || jsonb_build_object('is_completed', case when completed then 1 else 0 end,
                                           'completed_at', case when completed then to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') else null end,
                                           'completed_by', case when completed then me else null end,
                                           'updated_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
         updated_at = now(), server_updated_at = clock_timestamp()
   where user_id = owner and table_name = 'tasks' and row_uuid = task_uuid;
  return jsonb_build_object('ok', true, 'completed_by', me);
end $$;

-- ---------------------------------------------------------------- joint sync
-- Same contract as sync_push / sync_pull, for rows that belong to a pair.
create or replace function public.joint_push(rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  r jsonb;
  pid uuid;
  accepted int := 0;
  rejected jsonb := '[]'::jsonb;
  existing public.joint_rows%rowtype;
  incoming_updated timestamptz;
  incoming_deleted boolean;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not public.is_premium(uid) then raise exception 'premium plan required for cloud sync'; end if;
  for r in select * from jsonb_array_elements(coalesce(rows, '[]'::jsonb)) loop
    incoming_updated := (r ->> 'updated_at')::timestamptz;
    incoming_deleted := coalesce((r ->> 'deleted')::boolean, false);
    pid := nullif(r -> 'data' ->> 'joint_pair_id', '')::uuid;
    if pid is null then
      -- a tombstone carries no data: find the row by uuid across my pairs
      select jr.pair_id into pid from public.joint_rows jr
       where jr.table_name = r ->> 'table_name' and jr.row_uuid = r ->> 'row_uuid' and public.is_pair_member(jr.pair_id)
       limit 1;
      if pid is null then continue; end if;
    end if;
    if not public.is_pair_member(pid) then continue; end if;
    select * into existing from public.joint_rows where pair_id = pid and table_name = r ->> 'table_name' and row_uuid = r ->> 'row_uuid';
    if found and existing.updated_at > incoming_updated then
      rejected := rejected || jsonb_build_object(
        'table_name', existing.table_name, 'row_uuid', existing.row_uuid, 'data', existing.data,
        'updated_at', existing.updated_at, 'deleted_at', existing.deleted_at, 'server_updated_at', existing.server_updated_at);
      continue;
    end if;
    insert into public.joint_rows (pair_id, table_name, row_uuid, data, updated_at, deleted_at, server_updated_at, author_id)
    values (pid, r ->> 'table_name', r ->> 'row_uuid',
            case when incoming_deleted then null else r -> 'data' end,
            incoming_updated,
            case when incoming_deleted then now() else null end,
            clock_timestamp(), uid)
    on conflict (pair_id, table_name, row_uuid) do update
      set data = excluded.data, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at,
          server_updated_at = clock_timestamp(), author_id = uid;
    accepted := accepted + 1;
  end loop;
  return jsonb_build_object('accepted', accepted, 'rejected', rejected);
end $$;

create or replace function public.joint_pull(since timestamptz, page_size int default 500)
returns setof public.joint_rows language sql stable security definer set search_path = public as $$
  select jr.* from public.joint_rows jr
   where public.is_premium(auth.uid())
     and jr.pair_id in (select id from public.partner_pairs where auth.uid() in (user_a, user_b))
     and jr.server_updated_at > coalesce(since, '1970-01-01'::timestamptz)
   order by jr.server_updated_at asc
   limit greatest(1, least(coalesce(page_size, 500), 1000));
$$;

-- ---------------------------------------------------------------- video
-- Journal videos are bigger than photos; raise the per-file limit of the media bucket.
update storage.buckets set file_size_limit = 262144000 where id = 'media';   -- 250 MB

-- ---------------------------------------------------------------- grants
grant execute on function public.is_pair_member(uuid) to authenticated;
grant execute on function public.partner_display(uuid) to authenticated;
grant execute on function public.partner_create_invite(text, int) to authenticated;
grant execute on function public.partner_my_invites() to authenticated;
grant execute on function public.partner_accept_invite(text, int) to authenticated;
grant execute on function public.partner_list() to authenticated;
grant execute on function public.partner_set_level(uuid, int) to authenticated;
grant execute on function public.partner_remove(uuid) to authenticated;
grant execute on function public.partner_day(uuid, date) to authenticated;
grant execute on function public.partner_range(uuid, date, date) to authenticated;
grant execute on function public.partner_complete_task(uuid, text, boolean) to authenticated;
grant execute on function public.joint_push(jsonb) to authenticated;
grant execute on function public.joint_pull(timestamptz, int) to authenticated;
grant select on public.partner_links, public.partner_pairs, public.partner_invites, public.joint_rows to authenticated;
revoke execute on function public.random_code(int) from public, anon, authenticated;
