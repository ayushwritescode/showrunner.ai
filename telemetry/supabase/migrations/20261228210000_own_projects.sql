-- Change: a member sees the tickets of their own projects only, and a flood of alarms is refused instead of stored without end
-- Date: 2026-12-28
-- Whoever connects repositories sees the list of tickets of every project, so that a project that was just connected is not invisible.
-- Messages, findings and everything else inside a ticket stay with private.may_read.
create function private.sees_project(p_org text, p_project text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.org = p_org and m.user_id = auth.uid() and m.active
    and (m.may_connect or exists (select 1 from public.member_projects p where p.org = m.org and p.user_id = m.user_id and p.project = p_project)))
$$;
revoke all on function private.sees_project(text, text) from public;
grant execute on function private.sees_project(text, text) to authenticated;
alter policy read_summaries on public.workflow_summaries using (private.sees_project(org, project));
-- What nobody has put to a project yet is for everybody in the team: otherwise nobody would.
alter policy read_triage on public.triage using (case when project is null then private.is_member(org) else private.sees_project(org, project) end);

-- Refused means that the sender hears "try again" and does so. Nothing that was taken is thrown away.
create function private.alarms_have_room() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from private.inbox) >= 500 or (select count(*) from private.alarms where seen ->> 'kind' = 'group' and seen ->> 'state' = 'waiting') >= 1000 then raise exception 'Too many alarms wait'; end if;
  return new;
end $$;
revoke all on function private.alarms_have_room() from public;
create trigger inbox_has_room before insert on private.inbox for each row execute function private.alarms_have_room();
