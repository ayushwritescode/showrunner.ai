-- Change: The kind of every ticket, what waits in triage, and the roles, skills and rules of the teams, for the dashboard
-- Date: 2026-12-26
-- The kind decides in which queue a ticket is shown. It never decides who works on it.

alter table public.workflow_summaries add column kind text not null default 'development'
  check (kind in ('development', 'incident', 'bug', 'security', 'tests', 'infrastructure'));
-- Whoever last wrote the ticket down says what it is. Older tickets did not say it, and then what is there stays.
create function private.summary_kind() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.kind := coalesce((select e.data ->> 'kind' from public.events e where e.org = new.org and e.workflow = new.workflow and e.type = 'workflow.queued' and e.data ? 'kind' order by e.cursor desc limit 1), new.kind);
  return new;
end $$;
create trigger summaries_kind before insert or update on public.workflow_summaries for each row execute function private.summary_kind();

-- What waits in triage: alarms and tickets that no team has yet. The list in ClickUp stays the source. It is no part of the history,
-- because its project is only a first guess, and a workflow keeps its project for ever.
create table public.triage (
  org text not null references public.orgs, ticket text not null, ref text not null, title text not null, project text,
  kind text not null check (kind in ('development', 'incident', 'bug', 'security', 'tests', 'infrastructure')), url text, since timestamptz not null, primary key (org, ticket));
alter table public.triage enable row level security;
create policy read_triage on public.triage for select to authenticated using (private.is_member(org));
revoke all on public.triage from public, anon, authenticated;
grant select on public.triage to authenticated;
alter publication supabase_realtime add table public.triage;
-- The whole list at once. Only what differs is written, so that nobody is told of a change that is none.
create function public.factory_triage(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare o text;
begin
  select org into strict o from private.factory;
  delete from public.triage t where t.org = o and not exists (select 1 from jsonb_array_elements(p) x where x ->> 'ticket' = t.ticket);
  insert into public.triage as t (org, ticket, ref, title, project, kind, url, since)
    select o, x ->> 'ticket', x ->> 'ref', x ->> 'title', x ->> 'project', x ->> 'kind', x ->> 'url', (x ->> 'since')::timestamptz from jsonb_array_elements(p) x
  on conflict (org, ticket) do update set (ref, title, project, kind, url, since) = (excluded.ref, excluded.title, excluded.project, excluded.kind, excluded.url, excluded.since)
    where (t.ref, t.title, t.project, t.kind, t.url, t.since) is distinct from (excluded.ref, excluded.title, excluded.project, excluded.kind, excluded.url, excluded.since);
end $$;

-- Copied from the files that the sessions really load. The files stay the source; nobody can change them here.
create table public.library (
  org text not null references public.orgs, kind text not null check (kind in ('role', 'skill', 'rules')), id text not null, name text not null, about text not null default '',
  model text, effort text, tools text[] not null default '{}', body text not null, url text, revision text, place int not null default 0, updated_at timestamptz not null default now(),
  primary key (org, kind, id));
alter table public.library enable row level security;
create policy read_library on public.library for select to authenticated using (private.is_member(org));
revoke all on public.library from public, anon, authenticated;
grant select on public.library to authenticated;

-- Everybody on the team is shown by name, and nothing else about them. Whoever may not sign in any more is left out.
revoke select on public.members from authenticated;
grant select (org, user_id, name) on public.members to authenticated;
create policy read_team on public.members for select to authenticated using (active and private.is_member(org));

revoke all on function public.factory_triage(jsonb), private.summary_kind() from public, anon, authenticated;
grant execute on function public.factory_triage(jsonb) to service_role;
