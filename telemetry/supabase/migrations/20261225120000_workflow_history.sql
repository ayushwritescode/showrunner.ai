-- Change: History of delivery workflows, access rules and intake
-- Date: 2026-12-25
-- One append-only table of events is the only source of truth. The summary can be rebuilt from it.

create schema if not exists private;
revoke all on schema private from public;

create table public.orgs (id text primary key, name text not null);
create table public.projects (
  org text not null references public.orgs, id text not null, name text not null, primary key (org, id));
create table public.members (
  org text not null references public.orgs, user_id uuid not null, name text not null,
  level text not null default 'summary' check (level in ('summary', 'detail')),
  active boolean not null default true, primary key (org, user_id));
create table public.member_projects (
  org text not null, user_id uuid not null, project text not null, primary key (org, user_id, project),
  foreign key (org, user_id) references public.members on delete cascade,
  foreign key (org, project) references public.projects on delete cascade);

-- One row for each sender. Only the fingerprint of its key is kept.
create table private.credentials (
  id bigint generated always as identity primary key, key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  org text not null, project text not null, source text not null check (source in ('make', 'claude', 'github')),
  workflow text, attempt text, expires_at timestamptz not null, revoked_at timestamptz,
  created_at timestamptz not null default now(), foreign key (org, project) references public.projects);

create table public.workflows (
  org text not null, id text not null, project text not null, last_cursor bigint not null default 0,
  purged_to bigint not null default 0, created_at timestamptz not null default now(),
  primary key (org, id), foreign key (org, project) references public.projects);

create table public.events (
  org text not null, id text not null, workflow text not null, project text not null, cursor bigint not null,
  attempt text, run text, node text, "to" text, source text not null, seq bigint not null, at timestamptz not null,
  received_at timestamptz not null default clock_timestamp(), type text not null, data jsonb not null, v smallint not null,
  content_hash text not null, credential bigint not null references private.credentials,
  primary key (org, id), unique (org, workflow, cursor), foreign key (org, workflow) references public.workflows);
create index events_by_run on public.events (org, workflow, attempt, run, node);
create index events_by_type on public.events (org, workflow, type, cursor desc);
create index events_by_message on public.events (org, workflow, (data ->> 'message_id')) where data ? 'message_id';
create index events_by_finding on public.events (org, workflow, (data ->> 'finding_id')) where data ? 'finding_id';

create table private.quarantine (
  id bigint generated always as identity primary key, org text not null, event_id text not null, workflow text not null,
  content_hash text not null, event jsonb not null, credential bigint not null, received_at timestamptz not null default now(),
  unique (org, event_id, content_hash));

-- What every active member of the team may see. No messages, code, findings or evidence in here.
create table public.workflow_summaries (
  org text not null, workflow text not null, project text not null, ticket text not null, title text not null, cycle int not null,
  ticket_url text, owner_id text, owner text, state text not null, reason text, active boolean not null, role text, activity text,
  attempt int not null, run int not null, corrections int not null, failures boolean not null, incomplete boolean not null,
  environment text, started_at timestamptz, last_received timestamptz not null, cursor bigint not null,
  primary key (org, workflow), foreign key (org, workflow) references public.workflows on delete cascade);
create index summaries_by_ticket on public.workflow_summaries (org, ticket);
create index summaries_by_owner on public.workflow_summaries (org, owner_id, active);

-- History cannot be rewritten. Only the clean-up below may remove what is too old.
create function private.keep_history() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and coalesce(current_setting('factory.cleaning', true), '') = 'on' then return old; end if;
  raise exception 'The history of a workflow cannot be changed';
end $$;
create trigger events_keep before update or delete on public.events for each row execute function private.keep_history();
create trigger events_keep_all before truncate on public.events for each statement execute function private.keep_history();

create function private.is_member(p_org text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.org = p_org and m.user_id = auth.uid() and m.active)
$$;
create function private.may_read(p_org text, p_project text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m join public.member_projects p using (org, user_id)
    where m.org = p_org and p.project = p_project and m.user_id = auth.uid() and m.active and m.level = 'detail')
$$;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public;
grant execute on function private.is_member(text), private.may_read(text, text) to authenticated;

alter table public.orgs enable row level security;
alter table public.projects enable row level security;
alter table public.members enable row level security;
alter table public.member_projects enable row level security;
alter table public.workflows enable row level security;
alter table public.events enable row level security;
alter table public.workflow_summaries enable row level security;
alter table private.credentials enable row level security;
alter table private.quarantine enable row level security;

revoke all on public.orgs, public.projects, public.members, public.member_projects, public.workflows, public.events, public.workflow_summaries from anon, authenticated;
grant select on public.orgs, public.projects, public.members, public.member_projects, public.workflows, public.events, public.workflow_summaries to authenticated;
create policy read_org on public.orgs for select to authenticated using (private.is_member(id));
create policy read_projects on public.projects for select to authenticated using (private.is_member(org));
create policy read_self on public.members for select to authenticated using (user_id = (select auth.uid()) and active);
create policy read_own_projects on public.member_projects for select to authenticated using (user_id = (select auth.uid()) and private.is_member(org));
create policy read_workflows on public.workflows for select to authenticated using (private.may_read(org, project));
create policy read_events on public.events for select to authenticated using (private.may_read(org, project));
create policy read_summaries on public.workflow_summaries for select to authenticated using (private.is_member(org));

-- Works out the summary again from the events.
create function private.refresh_summary(p_org text, p_workflow text) returns void language plpgsql security definer set search_path = '' as $$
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
  select data ->> 'activity' into beat from public.events where org = p_org and workflow = p_workflow and type = 'heartbeat' order by seq desc limit 1;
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
    (select min(received_at) from public.events where org = p_org and workflow = p_workflow and type = 'attempt.started'), fresh, w.last_cursor)
  on conflict (org, workflow) do update set (project, ticket, title, cycle, ticket_url, owner_id, owner, state, reason, active, role, activity, attempt, run,
    corrections, failures, incomplete, environment, started_at, last_received, cursor) = (excluded.project, excluded.ticket, excluded.title, excluded.cycle, excluded.ticket_url,
    excluded.owner_id, excluded.owner, excluded.state, excluded.reason, excluded.active, excluded.role, excluded.activity, excluded.attempt, excluded.run, excluded.corrections,
    excluded.failures, excluded.incomplete, excluded.environment, excluded.started_at, excluded.last_received, excluded.cursor);
end $$;

-- Called only by the intake, which has checked the form of every event and removed secrets.
-- p_events: a list of {"event": …, "hash": …}. Answers one line for each event.
create function public.ingest_events(p_key_hash text, p_events jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.credentials; item jsonb; e jsonb; wf text; w public.workflows; old public.events; answers jsonb := '[]'; status text; cur bigint; touched text[] := '{}';
begin
  select * into c from private.credentials where key_hash = p_key_hash and revoked_at is null and expires_at > now();
  if not found then return jsonb_build_object('error', 'unknown key'); end if;
  -- One order of locking for everybody, so that two senders never wait for each other.
  for wf in select distinct x -> 'event' ->> 'workflow' from jsonb_array_elements(p_events) x order by 1 loop
    if c.workflow is null or c.workflow = wf then
      insert into public.workflows (org, id, project) values (c.org, wf, c.project) on conflict do nothing;
      perform 1 from public.workflows where org = c.org and id = wf for update;
    end if;
  end loop;
  for item in select x from jsonb_array_elements(p_events) x loop
    e := item -> 'event'; wf := e ->> 'workflow'; cur := null;
    select * into w from public.workflows where org = c.org and id = wf;
    if e ->> 'source' <> c.source or w.id is null or w.project <> c.project or (c.workflow is not null and c.workflow <> wf)
       or (c.attempt is not null and c.attempt is distinct from e ->> 'attempt') then
      status := 'refused';
    else
      insert into public.events (org, id, workflow, project, cursor, attempt, run, node, "to", source, seq, at, type, data, v, content_hash, credential)
      values (c.org, e ->> 'id', wf, c.project, w.last_cursor + 1, e ->> 'attempt', e ->> 'run', e ->> 'node', e ->> 'to', c.source, (e ->> 'seq')::bigint,
        (e ->> 'at')::timestamptz, e ->> 'type', e -> 'data', (e ->> 'v')::smallint, item ->> 'hash', c.id)
      on conflict (org, id) do nothing returning cursor into cur;
      if cur is not null then
        update public.workflows set last_cursor = cur where org = c.org and id = wf;
        status := 'accepted'; if not wf = any (touched) then touched := touched || wf; end if;
      else
        select * into old from public.events where org = c.org and id = e ->> 'id';
        if old.content_hash = item ->> 'hash' then status := 'duplicate'; cur := old.cursor;
        else
          status := 'conflict';
          insert into private.quarantine (org, event_id, workflow, content_hash, event, credential) values (c.org, e ->> 'id', wf, item ->> 'hash', e, c.id) on conflict do nothing;
        end if;
      end if;
    end if;
    answers := answers || jsonb_strip_nulls(jsonb_build_object('id', e ->> 'id', 'status', status, 'cursor', cur));
  end loop;
  foreach wf in array touched loop perform private.refresh_summary(c.org, wf); end loop;
  delete from public.workflows x where x.org = c.org and x.last_cursor = 0 and x.id in (select y -> 'event' ->> 'workflow' from jsonb_array_elements(p_events) y);
  return jsonb_build_object('events', answers);
end $$;
revoke all on function public.ingest_events(text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_events(text, jsonb) to service_role;

-- Removes the details of workflows without news for the given days. The summary stays.
create function private.remove_old_history(p_days int default 30) returns bigint language plpgsql security definer set search_path = '' as $$
declare gone bigint;
begin
  if p_days < 1 then raise exception 'At least one day'; end if;
  perform set_config('factory.cleaning', 'on', true);
  update public.workflows w set purged_to = w.last_cursor from public.workflow_summaries s
    where s.org = w.org and s.workflow = w.id and s.last_received < now() - make_interval(days => p_days) and w.purged_to < w.last_cursor;
  delete from public.events e using public.workflows w where w.org = e.org and w.id = e.workflow and e.cursor <= w.purged_to;
  get diagnostics gone = row_count;
  delete from private.quarantine where received_at < now() - make_interval(days => p_days);
  perform set_config('factory.cleaning', '', true);
  return gone;
end $$;
revoke all on all functions in schema private from public;
revoke execute on function private.keep_history(), private.refresh_summary(text, text), private.remove_old_history(int) from anon, authenticated;

-- Readable views of the same events, with the rights of the reader.
create view public.attempts with (security_invoker = true) as
  select org, workflow, attempt, min(received_at) filter (where type = 'attempt.started') as started_at, max(received_at) filter (where type = 'attempt.ended') as ended_at,
    min(data ->> 'fde') filter (where type = 'attempt.started') as owner, min(data ->> 'session') filter (where type = 'attempt.started') as session,
    min(data ->> 'vm') filter (where type in ('attempt.started', 'environment.ready')) as vm
  from public.events where attempt is not null group by org, workflow, attempt;
create view public.runs with (security_invoker = true) as
  select org, workflow, attempt, run, min(data ->> 'purpose') filter (where type = 'run.started') as purpose, min(data ->> 'previous_run') filter (where type = 'run.started') as previous_run,
    min(data ->> 'base') filter (where type = 'run.started') as base, min(data ->> 'outcome') filter (where type = 'run.finished') as outcome
  from public.events where run is not null group by org, workflow, attempt, run;
create view public.nodes with (security_invoker = true) as
  select org, workflow, attempt, run, node, min(data ->> 'role') filter (where type = 'node.started') as role, min(data ->> 'parent') filter (where type = 'node.started') as parent,
    min(at) filter (where type = 'node.started') as started_at, max(at) filter (where type in ('node.finished', 'node.failed')) as finished_at,
    max(data ->> 'verdict') filter (where type = 'node.finished') as verdict, bool_or(type = 'node.failed') as failed
  from public.events where node is not null group by org, workflow, attempt, run, node;
create view public.edges with (security_invoker = true) as
  select org, workflow, attempt, run, node as sender, "to" as recipient, type, id as source_event, data ->> 'message_id' as message_id,
    data ->> 'reply_to' as reply_to, data ->> 'finding_id' as finding_id, cursor from public.events where "to" is not null;
create view public.artifacts with (security_invoker = true) as
  select org, workflow, attempt, run, node, data ->> 'evidence_id' as evidence_id, data ->> 'name' as name, data ->> 'url' as url, data ->> 'digest' as digest,
    data ->> 'revision' as revision, data ->> 'classification' as classification, data ->> 'expires' as expires from public.events where type = 'evidence.linked';
revoke all on public.attempts, public.runs, public.nodes, public.edges, public.artifacts from anon, authenticated;
grant select on public.attempts, public.runs, public.nodes, public.edges, public.artifacts to authenticated;

alter publication supabase_realtime add table public.workflow_summaries, public.events;
