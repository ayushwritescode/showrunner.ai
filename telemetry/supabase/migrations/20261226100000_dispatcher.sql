-- Change: The dispatcher's own tables: settings, claims, lessons, alarms, and what still has to reach ClickUp
-- Date: 2026-12-26
-- Supabase does the work that was meant for Make. Only the packed function "dispatch" uses this, through factory_store.

alter table private.credentials drop constraint credentials_source_check;
update private.credentials set source = 'factory' where source = 'make';
alter table private.credentials add constraint credentials_source_check check (source in ('factory', 'claude', 'github'));

-- Exactly one factory. Switched off until a person switches it on.
create table private.factory (
  one boolean primary key default true check (one), enabled boolean not null default false, org text not null references public.orgs,
  workspace text not null, delivery_list text not null, capacity_list text not null, triage_list text, alarm_channel text,
  address text, last_full timestamptz);
create table private.factory_projects (
  org text not null, project text not null, repo text not null unique check (repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'), base text not null, staging text not null default 'staging', profile text not null,
  tests text not null default 'write' check (tests in ('write', 'existing')), at_once int not null default 1 check (at_once > 0), engineers text[],
  primary key (org, project), foreign key (org, project) references public.projects);
create table private.services (
  name text primary key, org text not null, project text not null, environment text check (environment in ('production', 'staging')), foreign key (org, project) references public.projects);
-- Keys of senders that belong to no single project. Only the fingerprint is kept.
create table private.doors (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'), door text not null check (door in ('clickup', 'alarm', 'clock')), expires_at timestamptz not null, revoked_at timestamptz);

-- A claim is never deleted: old ones count the attempts. The database itself forbids a second live one for a ticket.
create table private.claims (
  key text primary key, claim jsonb not null, ticket text generated always as (claim ->> 'ticket') stored not null, project text generated always as (claim ->> 'project') stored not null,
  attempt int generated always as ((claim ->> 'attempt')::int) stored not null, state text generated always as (claim ->> 'state') stored not null check (state in ('starting', 'running', 'uncertain', 'released')),
  made_at timestamptz not null default now(), unique (ticket, attempt), check (claim ->> 'key' = key));
create unique index one_live_claim on private.claims (ticket) where state <> 'released';
create table private.lessons (project text primary key, list jsonb not null);
create table private.alarms (key text primary key, seen jsonb not null);
create table private.inbox (id bigint generated always as identity primary key, alarm jsonb not null, at timestamptz not null default now(), tries int not null default 0, next_at timestamptz not null default now());
create table private.outbox (
  id bigint generated always as identity primary key, ticket text not null, what jsonb not null, at timestamptz not null default now(), tries int not null default 0, next_at timestamptz not null default now(), error text);
create index outbox_by_ticket on private.outbox (ticket, id);
-- Only one dispatcher works at a time. "again" remembers a wake-up that came meanwhile.
create table private.turn (one boolean primary key default true check (one), holder uuid, until timestamptz not null default '-infinity', again boolean not null default false);
insert into private.turn default values;
do $$ declare t text; begin
  foreach t in array array['factory', 'factory_projects', 'services', 'doors', 'claims', 'lessons', 'alarms', 'inbox', 'outbox', 'turn'] loop
    execute format('alter table private.%I enable row level security', t); execute format('revoke all on private.%I from public, anon, authenticated, service_role', t);
  end loop; end $$;

-- The history of the dispatcher itself. Its sender row has a key that nobody ever knew.
create function private.record_events(p_org text, p_project text, p_events jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare h text; answer jsonb;
begin
  if coalesce(jsonb_array_length(p_events), 0) = 0 then return; end if;
  if not exists (select 1 from public.projects where org = p_org and id = p_project) then return; end if; -- a ticket whose project is not chosen yet has no history
  select key_hash into h from private.credentials where org = p_org and project = p_project and source = 'factory' and revoked_at is null and expires_at > now() order by id limit 1;
  if h is null then
    h := encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex');
    insert into private.credentials (key_hash, org, project, source, expires_at) values (h, p_org, p_project, 'factory', 'infinity');
  end if;
  perform public.ingest_events(h, p_events);
end $$;

create function public.factory_store(p_do text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare f private.factory; t private.turn; x jsonb; c private.credentials; refused jsonb := '[]'; n int; o text;
begin
  if p_do = 'who' then -- who is knocking: a door, or one project's session or GitHub
    select door into o from private.doors where key_hash = p ->> 'hash' and revoked_at is null and expires_at > now();
    if found then return jsonb_build_object('door', o); end if;
    select * into c from private.credentials where key_hash = p ->> 'hash' and revoked_at is null and expires_at > now() and workflow is null;
    return case when found then jsonb_build_object('door', c.source, 'project', c.project) else '{}'::jsonb end;
  end if;
  select * into f from private.factory;
  if p_do = 'project' then -- which project a repository belongs to
    return coalesce((select jsonb_build_object('project', q.project, 'base', q.base, 'staging', q.staging, 'enabled', f.enabled) from private.factory_projects q where q.org = f.org and lower(q.repo) = lower(p ->> 'repo')), '{}'::jsonb);
  end if;
  if p_do = 'turn' then
    select * into t from private.turn for update;
    if t.until > now() and t.holder is distinct from (p ->> 'holder')::uuid then update private.turn set again = true; return '{"mine": false}'; end if;
    update private.turn set holder = (p ->> 'holder')::uuid, until = now() + make_interval(secs => (p ->> 'seconds')::int), again = false; return '{"mine": true}';
  end if;
  if p_do = 'rest' then
    select * into t from private.turn for update;
    if t.holder is distinct from (p ->> 'holder')::uuid then return '{"again": false}'; end if;
    if t.again and not coalesce((p ->> 'leave')::boolean, false) then update private.turn set again = false; return '{"again": true}'; end if;
    update private.turn set holder = null, until = '-infinity', again = t.again or coalesce((p ->> 'failed')::boolean, false); return '{"again": false}';
  end if;
  if p_do = 'read' then
    if coalesce((p ->> 'full')::boolean, false) then update private.factory set last_full = now(); end if;
    return jsonb_build_object('settings', to_jsonb(f), 'projects', coalesce((select jsonb_agg(to_jsonb(q) order by q.project) from private.factory_projects q where q.org = f.org), '[]'),
      'services', coalesce((select jsonb_agg(to_jsonb(s)) from private.services s where s.org = f.org), '[]'),
      'claims', coalesce((select jsonb_agg(k.claim order by k.made_at, k.key) from private.claims k where k.state <> 'released' or k.made_at > now() - interval '30 days' or k.ticket in (select jsonb_array_elements_text(coalesce(p -> 'tickets', '[]')))
        or k.ticket = (select r.ticket from private.claims r where r.key = p ->> 'run')), '[]'),
      'lessons', coalesce((select jsonb_object_agg(l.project, l.list) from private.lessons l), '{}'), 'waiting', coalesce((select jsonb_agg(distinct b.ticket) from private.outbox b), '[]'));
  end if;
  if p_do = 'outbox' then -- for each ticket in the order of writing: a later write never overtakes an earlier one
    return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'ticket', b.ticket, 'tries', b.tries, 'what', b.what) order by b.id) from (select * from private.outbox b1 where (p ->> 'ticket' is null or b1.ticket = p ->> 'ticket')
      and not exists (select 1 from private.outbox b0 where b0.ticket = b1.ticket and b0.id <= b1.id and b0.next_at > now()) order by b1.id limit 50) b), '[]');
  end if;
  if p_do = 'sent' then delete from private.outbox where id = (p ->> 'id')::bigint; return '{}'; end if;
  if p_do = 'unsent' then update private.outbox set tries = tries + 1, error = left(p ->> 'error', 300), next_at = now() + least(interval '1 hour', make_interval(secs => 15 * power(2, least(tries, 10)))) where id = (p ->> 'id')::bigint; return '{}'; end if;
  if p_do = 'alarm' then insert into private.inbox (alarm) values (p -> 'alarm'); return '{}'; end if;
  if p_do = 'inbox' then return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'alarm', i.alarm) order by i.id) from (select * from private.inbox where next_at <= now() order by id limit 20) i), '[]'); end if;
  if p_do = 'later' then update private.inbox set tries = tries + 1, next_at = now() + least(interval '1 hour', make_interval(secs => 30 * power(2, least(tries, 8)))) where id = (p ->> 'id')::bigint; return '{}'; end if;
  if p_do = 'seen' then return coalesce((select seen from private.alarms where key = p ->> 'key'), 'null'); end if;
  if p_do = 'save' then -- everything that belongs together, or nothing
    if p ? 'holder' then
      select * into t from private.turn for update;
      if t.holder is distinct from (p ->> 'holder')::uuid or t.until <= now() then raise exception 'Another dispatcher has taken over'; end if;
    end if;
    if p ? 'claim' then
      insert into private.claims (key, claim) values (p -> 'claim' ->> 'key', p -> 'claim') on conflict do nothing; get diagnostics n = row_count;
      if n = 0 then return '{"saved": false}'; end if;
    end if;
    for x in select * from jsonb_array_elements(coalesce(p -> 'changes', '[]')) loop -- released is final
      update private.claims k set claim = k.claim || (x -> 'change') || jsonb_build_object('key', k.key, 'ticket', k.ticket, 'attempt', k.attempt) where k.key = x ->> 'key' and k.state <> 'released';
    end loop;
    for x in select * from jsonb_array_elements(coalesce(p -> 'lessons', '[]')) loop
      insert into private.lessons values (x ->> 'project', x -> 'list') on conflict (project) do update set list = excluded.list;
    end loop;
    if p ? 'seen' then insert into private.alarms values (p -> 'seen' ->> 'key', p -> 'seen') on conflict (key) do update set seen = private.alarms.seen || excluded.seen; end if;
    if p ? 'inbox' then delete from private.inbox where id = (p ->> 'inbox')::bigint; end if;
    for x in select * from jsonb_array_elements(coalesce(p -> 'outbox', '[]')) loop insert into private.outbox (ticket, what) values (x ->> 'ticket', x -> 'what'); end loop;
    for x in select * from jsonb_array_elements(coalesce(p -> 'events', '[]')) loop perform private.record_events(f.org, x ->> 'project', x -> 'list'); end loop;
    return '{"saved": true}';
  end if;
  raise exception 'Unknown request to the store';
end $$;
revoke all on function public.factory_store(text, jsonb) from public, anon, authenticated;
grant execute on function public.factory_store(text, jsonb) to service_role;

-- True when the dispatcher has something to do that no message will tell it about.
create function private.something_open() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.outbox where next_at <= now()) or exists (select 1 from private.inbox where next_at <= now()) -- also while the factory is switched off
    or exists (select 1 from private.factory f where f.enabled and (f.last_full is null or f.last_full < now() - interval '1 hour' or (select again from private.turn)
      or exists (select 1 from private.claims where state = 'starting' and made_at < now() - interval '5 minutes')))
$$;
-- Supabase's clock looks here every minute and calls the function only when something is open. The key lies in Supabase's vault, put there by a person.
create function private.ring() returns void language plpgsql security definer set search_path = '' as $$
declare k text; a text;
begin
  if not private.something_open() then return; end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''factory_clock''' into k; select address into a from private.factory;
  if k is null or a is null then return; end if;
  execute 'select net.http_post(url := $1, headers := $2, body := ''{}''::jsonb, timeout_milliseconds := 5000)' using a || '/wake', jsonb_build_object('content-type', 'application/json', 'authorization', 'Bearer ' || k);
end $$;
do $$ begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') and exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron; create extension if not exists pg_net;
    perform cron.schedule('factory-clock', '* * * * *', 'select private.ring()');
    perform cron.schedule('factory-clean-up', '17 2 * * *', 'select private.remove_old_history()');
  end if;
end $$;
revoke all on all functions in schema private from public;
revoke execute on function private.record_events(text, text, jsonb), private.something_open(), private.ring() from anon, authenticated, service_role;
