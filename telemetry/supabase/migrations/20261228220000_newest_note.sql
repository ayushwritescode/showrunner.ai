-- Change: the note of a ticket in the list comes from its newest run
-- Date: 2026-12-28
-- Every session numbers its reports from one, so the highest number of a ticket can belong to an earlier run: tickets at work were listed as
-- "Stopped, waits for a person". As before otherwise.
create or replace function private.refresh_summary(p_org text, p_workflow text) returns void language plpgsql security definer set search_path = '' as $$
declare
  w public.workflows; q jsonb; o jsonb; st public.events; prod public.events; att text; begun public.events; cur int; ordinal int;
  s text := 'Queued'; reason text; running text; ended boolean; moved boolean; gaps boolean; lost boolean; beat text; fresh timestamptz; title text; ticket text; fde text;
begin
  select * into strict w from public.workflows where org = p_org and id = p_workflow;
  select data into q from public.events where org = p_org and workflow = p_workflow and type = 'workflow.queued' order by cursor desc limit 1;
  select data into o from public.events where org = p_org and workflow = p_workflow and type = 'owner.assigned' order by seq desc, cursor desc limit 1;
  select * into st from public.events where org = p_org and workflow = p_workflow and type = 'workflow.state' order by cursor desc limit 1;
  select * into prod from public.events where org = p_org and workflow = p_workflow and type = 'production_pr.opened' order by cursor desc limit 1;
  select attempt into att from public.events where org = p_org and workflow = p_workflow and attempt is not null order by substr(attempt, 2)::int desc limit 1;
  select * into begun from public.events where org = p_org and workflow = p_workflow and type = 'attempt.started' and attempt = att order by cursor limit 1;
  select e.data ->> 'fde', e.data ->> 'ticket' into fde, ticket from public.events e where e.org = p_org and e.workflow = p_workflow and e.type = 'attempt.started' and e.attempt = att order by e.cursor limit 1;
  select coalesce(max(substr(run, 2)::int), 0) into cur from public.events where org = p_org and workflow = p_workflow and attempt = att;
  select count(*) into ordinal from (select distinct attempt, run from public.events where org = p_org and workflow = p_workflow and run is not null) x;
  select n.data ->> 'role' into running from public.events n where n.org = p_org and n.workflow = p_workflow and n.attempt = att and n.type = 'node.started'
    and not exists (select 1 from public.events f where f.org = p_org and f.workflow = p_workflow and f.attempt = att and f.run = n.run and f.node = n.node and f.type in ('node.finished', 'node.failed'))
    order by n.cursor desc limit 1;
  select exists (select 1 from public.events where org = p_org and workflow = p_workflow and attempt = att and type = 'attempt.ended') into ended;
  select count(distinct data ->> 'vm') > 1 into moved from public.events where org = p_org and workflow = p_workflow and attempt = att and type in ('attempt.started', 'environment.ready');
  if att is not null then
    s := 'Starting';
    if cur > 0 then
      s := case when exists (select 1 from public.events n where n.org = p_org and n.workflow = p_workflow and n.attempt = att and n.type = 'node.started' and n.data ->> 'role' ~* 'review|security|database'
        and not exists (select 1 from public.events f where f.org = p_org and f.workflow = p_workflow and f.attempt = att and f.run = n.run and f.node = n.node and f.type in ('node.finished', 'node.failed')))
        then 'Reviewing' else 'Building' end;
    end if;
    if exists (select 1 from public.events where org = p_org and workflow = p_workflow and attempt = att and type = 'deployment.ready') then s := 'Staging test'; end if;
    if ended or moved then s := 'Needs attention'; end if;
    if prod.attempt = att then s := 'Production PR'; end if;
  end if;
  if st.id is not null and (begun.id is null or st.cursor > begun.cursor or st.data ->> 'state' in ('Cancelled', 'Released'))
     and not coalesce(st.cursor < prod.cursor, false) then s := st.data ->> 'state'; end if;
  reason := st.data ->> 'reason';
  -- The session numbers its own events without holes; numbers used by another source in the sample count as present.
  select exists (
    select 1 from (select attempt, max(seq) filter (where source = 'claude') as top from public.events where org = p_org and workflow = p_workflow and attempt is not null group by attempt) a
    where a.top > (select count(distinct x.seq) from public.events x where x.org = p_org and x.workflow = p_workflow and x.attempt = a.attempt and x.seq <= a.top)) into gaps;
  select exists (select 1 from public.events where org = p_org and workflow = p_workflow and type = 'telemetry.gap' and (data ->> 'lost')::int > 0) into lost;
  select data ->> 'activity' into beat from public.events where org = p_org and workflow = p_workflow and attempt = att and type = 'heartbeat' order by seq desc limit 1;
  select received_at into fresh from public.events where org = p_org and workflow = p_workflow order by cursor desc limit 1;
  insert into public.workflow_summaries as t values (
    p_org, p_workflow, w.project, coalesce(q ->> 'ticket', ticket, p_workflow), coalesce(q ->> 'title', ''), coalesce((q ->> 'cycle')::int, 1),
    q ->> 'ticket_url', o ->> 'owner', coalesce(o ->> 'name', fde), s, reason,
    att is not null and not ended and s not in ('Cancelled', 'Released'), running, coalesce(beat, running),
    coalesce(substr(att, 2)::int, 0), ordinal,
    (select count(distinct (attempt, data ->> 'next_run')) from public.events where org = p_org and workflow = p_workflow and type = 'correction.requested'),
    exists (select 1 from public.events where org = p_org and workflow = p_workflow and (type = 'node.failed' or data ->> 'verdict' in ('failed', 'blocked'))),
    gaps or lost or moved,
    (select data ->> 'profile' from public.events where org = p_org and workflow = p_workflow and attempt = att and type = 'environment.ready' order by cursor desc limit 1),
    (select min(received_at) from public.events where org = p_org and workflow = p_workflow and type = 'attempt.started'), fresh, w.last_cursor,
    private.run_agents(p_org, p_workflow))
  on conflict (org, workflow) do update set (project, ticket, title, cycle, ticket_url, owner_id, owner, state, reason, active, role, activity, attempt, run,
    corrections, failures, incomplete, environment, started_at, last_received, cursor, agents) = (excluded.project, excluded.ticket, excluded.title, excluded.cycle, excluded.ticket_url,
    excluded.owner_id, excluded.owner, excluded.state, excluded.reason, excluded.active, excluded.role, excluded.activity, excluded.attempt, excluded.run, excluded.corrections,
    excluded.failures, excluded.incomplete, excluded.environment, excluded.started_at, excluded.last_received, excluded.cursor, excluded.agents);
end $$;

-- What is already listed, from the history that is still there.
update public.workflow_summaries s set activity = coalesce((select e.data ->> 'activity' from public.events e where e.org = s.org and e.workflow = s.workflow and e.attempt = 'a' || s.attempt and e.type = 'heartbeat' order by e.seq desc limit 1), s.role)
  from public.workflows w where w.org = s.org and w.id = s.workflow and w.purged_to = 0;
