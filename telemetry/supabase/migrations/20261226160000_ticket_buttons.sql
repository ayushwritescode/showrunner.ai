-- Change: Hold, resume, restart and cancel a ticket from the dashboard
-- Date: 2026-12-26
-- The page only asks. ClickUp's field "Command" stays the one place that says what a person wants: the dispatcher writes it there,
-- and what happens then is decided where it always was (automation/dispatch.ts). Every press is kept with who and when.

alter table public.members add column may_command boolean not null default false;

create table private.moves (state text not null, command text not null check (command in ('Hold', 'Resume', 'Retry', 'Cancel')), place int not null, primary key (state, command));
alter table private.moves enable row level security;
revoke all on private.moves from public, anon, authenticated, service_role;
insert into private.moves
  select s, c, p from unnest(array['Queued', 'Starting', 'Building', 'Testing', 'Reviewing', 'Waiting for staging', 'Staging test', 'Production PR']) s, (values ('Hold', 1), ('Cancel', 4)) c(c, p)
  union all select s, 'Retry', 3 from unnest(array['Starting', 'Building', 'Testing', 'Reviewing', 'Waiting for staging', 'Staging test']) s
  union all select s, c, p from unnest(array['On hold', 'Needs attention']) s, (values ('Resume', 2), ('Retry', 3), ('Cancel', 4)) c(c, p);

create table public.presses (
  id bigint generated always as identity primary key, org text not null, workflow text not null, project text not null, ticket text not null, command text not null, seen text not null, stopped boolean not null default false,
  by_id uuid not null, by_name text not null, at timestamptz not null default now(), done_at timestamptz,
  -- Null: it was written to the ticket. Otherwise why not.
  refused text, foreign key (org, project) references public.projects);
create unique index one_open_press on public.presses (org, workflow) where done_at is null;
alter table public.presses enable row level security;
create policy read_presses on public.presses for select to authenticated using (private.may_read(org, project));
revoke all on public.presses from public, anon, authenticated;
grant select on public.presses to authenticated;
alter publication supabase_realtime add table public.presses;

-- What the page may offer: whether anybody carries it out, whether this person may, and what fits each state.
create function public.buttons(p_org text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', exists (select 1 from private.factory f where f.org = p_org and f.enabled), 'may', m.may_command and m.level = 'detail',
    'moves', (select jsonb_object_agg(state, list) from (select state, jsonb_agg(command order by place) as list from private.moves group by state) x))
  from public.members m where m.org = p_org and m.user_id = auth.uid() and m.active
$$;

create function public.press(p_org text, p_workflow text, p_command text, p_seen text, p_stopped boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.members; f private.factory; s public.workflow_summaries; k private.claims; task text; n bigint;
begin
  select * into me from public.members where org = p_org and user_id = auth.uid() and active;
  select * into s from public.workflow_summaries where org = p_org and workflow = p_workflow;
  if me.user_id is null or s.workflow is null or not private.may_read(p_org, s.project) then return jsonb_build_object('refused', 'There is no such ticket for you'); end if;
  if not me.may_command then return jsonb_build_object('refused', 'You may look at tickets, but not steer them'); end if;
  select * into f from private.factory where org = p_org;
  if not coalesce(f.enabled, false) then return jsonb_build_object('refused', 'The factory is switched off, so nobody would carry this out'); end if;
  if s.state <> p_seen then return jsonb_build_object('refused', 'The ticket has moved on: ' || s.state); end if;
  if not exists (select 1 from private.moves where state = s.state and command = p_command) then return jsonb_build_object('refused', 'That does not fit a ticket that is: ' || s.state); end if;
  if exists (select 1 from public.workflow_summaries o where o.org = s.org and o.project = s.project and o.ticket = s.ticket and o.cycle > s.cycle) then return jsonb_build_object('refused', 'This is an earlier round of the ticket. Open the newest one'); end if;
  select * into k from private.claims c where c.claim ->> 'workflow' = p_workflow order by attempt desc limit 1;
  -- Without a session there is only the ticket's address, which the dispatcher wrote. It checks again that the ticket is in its list.
  task := coalesce(k.ticket, substring(s.ticket_url from '^https://app\.clickup\.com/t/([A-Za-z0-9]+)$'));
  if task is null or p_workflow not like 'wf-%' then return jsonb_build_object('refused', 'The factory does not run this ticket'); end if;
  if p_command in ('Retry', 'Cancel') and not coalesce(p_stopped, false) and k.state in ('starting', 'running', 'uncertain') then
    return jsonb_build_object('ask', 'stopped', 'session', k.claim ->> 'sessionUrl'); end if;
  insert into public.presses (org, workflow, project, ticket, command, seen, stopped, by_id, by_name)
    values (p_org, p_workflow, s.project, s.ticket, p_command, p_seen, coalesce(p_stopped, false) and k.state in ('starting', 'running', 'uncertain'), me.user_id, me.name) on conflict do nothing returning id into n;
  if n is null then return jsonb_build_object('refused', 'Somebody has just asked for something here. Wait until that is done'); end if;
  insert into private.outbox (ticket, what) select task, jsonb_build_object('do', 'press', 'id', n, 'command', p_command, 'seen', p_seen, 'stopped', p.stopped, 'by', me.name) from public.presses p where p.id = n;
  return jsonb_build_object('asked', n);
end $$;

create function public.factory_pressed(p jsonb) returns void language sql security definer set search_path = '' as $$
  update public.presses set done_at = now(), refused = left(p ->> 'refused', 300) where id = (p ->> 'id')::bigint and done_at is null
$$;
revoke all on function public.buttons(text), public.press(text, text, text, text, boolean), public.factory_pressed(jsonb) from public, anon, authenticated;
grant execute on function public.buttons(text), public.press(text, text, text, text, boolean) to authenticated;
grant execute on function public.factory_pressed(jsonb) to service_role;
