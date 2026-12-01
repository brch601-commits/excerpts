-- 1.2.0: tasks carry a planned start time ('HH:MM'); partners at level 2+ see it
-- next to the actual completion time. Pure JSON payload change on sync_rows —
-- only the partner_day function needs to know the new field.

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
             'planned_start', r.data ->> 'planned_start',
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
