-- Change: When a ticket was added, begun and finished, so that the dashboard can sort by it
-- Date: 2026-12-27
-- The dates are when it happened, not when the store heard of it: work from before the store was loaded later.

alter table public.workflow_summaries add column added_at timestamptz, add column finished_at timestamptz;
create function private.summary_dates() returns trigger language plpgsql security definer set search_path = '' as $$
declare added timestamptz; begun timestamptz; done timestamptz;
begin
  select min(at), min(at) filter (where type = 'attempt.started') into added, begun from public.events where org = new.org and workflow = new.workflow;
  select at into done from public.events where org = new.org and workflow = new.workflow and type = 'workflow.state' order by cursor desc limit 1;
  new.added_at := added; new.started_at := begun; new.finished_at := case when new.state in ('Released', 'Cancelled') then done end;
  if tg_op = 'UPDATE' then
    -- The clean-up removes old history, but not what was read from it. least() passes over what is missing.
    new.added_at := least(old.added_at, new.added_at); new.started_at := least(old.started_at, new.started_at);
    if new.state = old.state then new.finished_at := coalesce(new.finished_at, old.finished_at); end if;
  end if;
  return new;
end $$;
revoke all on function private.summary_dates() from public, anon, authenticated;
create trigger summaries_dates before insert or update on public.workflow_summaries for each row execute function private.summary_dates();
-- What is already listed.
update public.workflow_summaries set cursor = cursor;
