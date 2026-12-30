-- Same Sales user, same activity, same date and time: one session. New bookings already follow this; these
-- are the ones that were moved onto each other. The later session's applicants take a seat in the earlier
-- one, when they fit. Nothing is deleted: the emptied session is kept as "merged", with both histories.
create or replace function public.merge_twin_sessions() returns integer language plpgsql set search_path = public as $$
declare
  src record;
  target bigint;
  done integer := 0;
begin
  for src in
    select s.* from schedule_sessions s
    where s.activity_type = 'orientation' and s.status in ('pending', 'confirmed') and s.handler_id is not null
      and exists (select 1 from schedule_session_participants p where p.session_id = s.id and p.attendance_status not in ('cancelled', 'removed'))
    order by s.id
  loop
    select t.id into target from schedule_sessions t
    where t.id < src.id and t.activity_type = src.activity_type and t.handler_id = src.handler_id and t.start_at = src.start_at and t.end_at = src.end_at
      and t.status in ('pending', 'confirmed')
      and (select count(*) from schedule_session_participants p where p.session_id in (t.id, src.id) and p.attendance_status not in ('cancelled', 'removed')) <= t.max_capacity
      and not exists (select 1 from schedule_session_participants p join schedule_session_participants o on o.applicant_id = p.applicant_id and o.session_id = t.id
                      where p.session_id = src.id and p.attendance_status not in ('cancelled', 'removed'))
    order by t.id limit 1;
    continue when target is null;

    insert into schedule_session_history (session_id, action, from_value, to_value, remarks)
      select target, 'merged', null, jsonb_build_object('merged_from_session_id', src.id, 'applicant_ids', jsonb_agg(p.applicant_id order by p.id)), 'Same handler, date and time: one session.'
      from schedule_session_participants p where p.session_id = src.id and p.attendance_status not in ('cancelled', 'removed');
    insert into schedule_session_history (session_id, action, from_value, to_value, remarks)
      values (src.id, 'merged', jsonb_build_object('status', src.status), jsonb_build_object('status', 'merged', 'merged_into_session_id', target), 'Same handler, date and time: one session.');
    update activity_schedules a set session_key = 'session-' || target from schedule_session_participants p
      where p.activity_schedule_id = a.id and p.session_id = src.id and p.attendance_status not in ('cancelled', 'removed');
    update schedule_session_participants set session_id = target, updated_at = now() where session_id = src.id and attendance_status not in ('cancelled', 'removed');
    update schedule_notices set requested_session_id = target where requested_session_id = src.id and request_state = 'requested';
    update schedule_changes set session_id = target where session_id = src.id and state = 'waiting';
    if src.status = 'pending' then update schedule_sessions set status = 'pending', updated_at = now() where id = target; end if;
    update schedule_sessions set status = 'merged', merged_into_session_id = target, merge_suggested = false, updated_at = now() where id = src.id;
    done := done + 1;
  end loop;
  return done;
end $$;
-- Only the server runs it.
revoke all on function public.merge_twin_sessions() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function public.merge_twin_sessions() from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on function public.merge_twin_sessions() from authenticated; end if;
end $$;

select public.merge_twin_sessions();
