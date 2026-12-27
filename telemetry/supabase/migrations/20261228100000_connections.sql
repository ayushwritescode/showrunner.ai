-- Change: Connections to other services, made on the page; their keys lie encrypted in the vault
-- Date: 2026-12-28
-- A key goes in and never comes out to a person: no function that a signed-in person may call returns one, and the table says only that
-- a key is there, who put it there and when. The dispatcher reads the keys with the server's own role. Every change is written down.

alter table public.members add column may_connect boolean not null default false;
alter table private.factory add column kit text check (kit ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$');
comment on column private.factory.kit is 'The repository of this organisation with the tools and the test set-ups, in its folder factory';

create table private.connections (
  kind text not null check (kind in ('clickup', 'clickup-hook', 'github-hook', 'routine', 'key')), name text not null default '', secret uuid not null,
  -- Only for the kind "key": whose sessions may get it. No project means all of them.
  org text not null, project text, sessions boolean not null default false,
  by_name text not null, at timestamptz not null default now(), heard_at timestamptz, problem text,
  primary key (kind, name), foreign key (org, project) references public.projects);
create table private.connection_log (id bigint generated always as identity primary key, org text not null, what text not null, by_id uuid not null, by_name text not null, at timestamptz not null default now());
alter table private.connections enable row level security;
alter table private.connection_log enable row level security;
revoke all on private.connections, private.connection_log from public, anon, authenticated, service_role;
create function private.keep_log() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'What was changed cannot be rewritten'; end $$;
create trigger log_keeps before update or delete or truncate on private.connection_log for each statement execute function private.keep_log();

-- Which organisations a person belongs to, and whether the page may offer the connections. Also before the first ticket.
create function public.my_orgs() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'may_connect', m.may_connect) order by o.name), '[]') from public.members m join public.orgs o on o.id = m.org where m.user_id = auth.uid() and m.active
$$;

create function private.keep_secret(p_name text, p_value text) returns uuid language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  select id into s from vault.secrets where name = p_name;
  if s is null then return vault.create_secret(p_value, p_name); end if;
  perform vault.update_secret(s, p_value); return s;
end $$;

-- The desk behind the page. The caller is the service, which has checked the person's sign-in; whether that person may do this is decided here.
create function public.factory_desk(p_user uuid, p_org text, p_do text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.members; f private.factory; x jsonb; s jsonb; n text;
begin
  select * into me from public.members where org = p_org and user_id = p_user and active and may_connect;
  if not found then return '{"refused": true}'; end if;
  select * into f from private.factory;
  if f.org is not null and f.org <> p_org then return '{"refused": true}'; end if; -- one installation works for one organisation
  if p_do = 'look' then
    return jsonb_build_object('settings', case when f.org is null then null else to_jsonb(f) - 'one' - 'last_full' - 'address' end,
      'projects', coalesce((select jsonb_agg(jsonb_build_object('project', q.project, 'name', r.name, 'repo', q.repo, 'base', q.base, 'staging', q.staging, 'tests', q.tests, 'at_once', q.at_once, 'environment', q.environment) order by q.project)
        from private.factory_projects q join public.projects r on r.org = q.org and r.id = q.project where q.org = p_org), '[]'),
      'connections', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'name', c.name, 'who', (select s.name from public.seats s where c.kind = 'routine' and s.org = p_org and s.id = split_part(c.name, ':', 1)), 'project', c.project, 'sessions', c.sessions, 'by', c.by_name, 'at', c.at, 'heard_at', c.heard_at, 'problem', c.problem) order by c.kind, c.name) from private.connections c), '[]'),
      'senders', coalesce((select jsonb_agg(distinct c.project) from private.credentials c where c.org = p_org and c.source = 'claude' and c.revoked_at is null and c.expires_at > now() + interval '2 days'), '[]'),
      'services', coalesce((select jsonb_agg(jsonb_build_object('name', v.name, 'project', v.project, 'environment', v.environment) order by v.name) from private.services v where v.org = p_org), '[]'),
      'alarm', exists (select 1 from private.doors where door = 'alarm' and revoked_at is null and expires_at > now()), 'clock', exists (select 1 from private.doors where door = 'clock' and revoked_at is null and expires_at > now()) and exists (select 1 from vault.secrets where name = 'factory_clock'),
      'log', coalesce((select jsonb_agg(jsonb_build_object('what', l.what, 'by', l.by_name, 'at', l.at) order by l.id desc) from (select * from private.connection_log where org = p_org order by id desc limit 30) l), '[]'));
  end if;
  if p_do <> 'save' then raise exception 'Unknown request to the desk'; end if;
  -- Everything that belongs together, or nothing of it.
  select string_agg(q.name, ', ') into n from public.projects q where q.org = p_org and q.id in (select jsonb_array_elements_text(coalesce(p -> 'without', '[]'))) and exists (select 1 from private.claims c where c.project = q.id and c.state <> 'released');
  if n is not null then return jsonb_build_object('no', 'A session is at work in ' || n); end if; -- before anything is written
  if p ? 'settings' then
    s := p -> 'settings';
    if f.org is null then insert into private.factory (org, workspace, delivery_list, capacity_list, automatic) values (p_org, coalesce(s ->> 'workspace', ''), coalesce(s ->> 'delivery_list', ''), coalesce(s ->> 'capacity_list', ''), true) returning * into f; end if;
    update private.factory set workspace = coalesce(s ->> 'workspace', workspace), delivery_list = coalesce(s ->> 'delivery_list', delivery_list), capacity_list = coalesce(s ->> 'capacity_list', capacity_list), address = coalesce(s ->> 'address', address),
      triage_list = case when s ? 'triage_list' then nullif(s ->> 'triage_list', '') else triage_list end, alarm_channel = case when s ? 'alarm_channel' then nullif(s ->> 'alarm_channel', '') else alarm_channel end,
      kit = case when s ? 'kit' then nullif(s ->> 'kit', '') else kit end, environments = coalesce(s -> 'environments', environments), automatic = coalesce((s ->> 'automatic')::boolean, automatic),
      enabled = coalesce((s ->> 'enabled')::boolean, enabled);
  end if;
  for x in select * from jsonb_array_elements(coalesce(p -> 'projects', '[]')) loop
    insert into public.projects (org, id, name) values (p_org, x ->> 'project', x ->> 'name') on conflict (org, id) do update set name = excluded.name;
    insert into private.factory_projects (org, project, repo, base, staging, profile) values (p_org, x ->> 'project', x ->> 'repo', x ->> 'base', coalesce(x ->> 'staging', 'staging'), x ->> 'project')
      on conflict (org, project) do update set repo = excluded.repo, base = excluded.base, staging = excluded.staging;
  end loop;
  for n in select jsonb_array_elements_text(coalesce(p -> 'without', '[]')) loop -- its history stays
    delete from private.services where org = p_org and project = n; delete from private.factory_projects where org = p_org and project = n;
    update private.credentials set revoked_at = now() where org = p_org and project = n and source = 'claude' and revoked_at is null;
  end loop;
  if p ? 'services' then -- the whole list at once
    delete from private.services where org = p_org;
    insert into private.services (name, org, project, environment) select v ->> 'name', p_org, v ->> 'project', v ->> 'environment' from jsonb_array_elements(p -> 'services') v;
  end if;
  for x in select * from jsonb_array_elements(coalesce(p -> 'keys', '[]')) loop
    insert into private.connections as c (kind, name, secret, org, project, sessions, by_name, problem)
      values (x ->> 'kind', coalesce(x ->> 'name', ''), private.keep_secret('connection:' || (x ->> 'kind') || ':' || coalesce(x ->> 'name', ''), x ->> 'value'), p_org, x ->> 'project', coalesce((x ->> 'sessions')::boolean, false), me.name, x ->> 'problem')
      on conflict (kind, name) do update set secret = excluded.secret, project = excluded.project, sessions = excluded.sessions, by_name = excluded.by_name, at = now(), heard_at = null, problem = excluded.problem;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'drop', '[]')) loop
    delete from vault.secrets v using private.connections c where c.secret = v.id and c.kind = x ->> 'kind' and c.name = coalesce(x ->> 'name', '');
    delete from private.connections c where c.kind = x ->> 'kind' and c.name = coalesce(x ->> 'name', '');
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'problems', '[]')) loop update private.connections c set problem = x ->> 'problem' where c.kind = x ->> 'kind' and c.name = coalesce(x ->> 'name', ''); end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'senders', '[]')) loop -- the old key works one more day, so that nothing at work falls silent
    update private.credentials set expires_at = least(expires_at, now() + interval '1 day') where org = p_org and project = x ->> 'project' and source = 'claude' and revoked_at is null;
    insert into private.credentials (key_hash, org, project, source, expires_at) values (x ->> 'hash', p_org, x ->> 'project', 'claude', now() + interval '1 year');
  end loop;
  if p ? 'alarm' then update private.doors set revoked_at = now() where door = 'alarm' and revoked_at is null; insert into private.doors values (p ->> 'alarm', 'alarm', now() + interval '1 year'); end if;
  if p ? 'clock' then update private.doors set revoked_at = now() where door = 'clock' and revoked_at is null; insert into private.doors values (p -> 'clock' ->> 'hash', 'clock', now() + interval '10 years');
    perform private.keep_secret('factory_clock', p -> 'clock' ->> 'key'); end if;
  insert into private.connection_log (org, what, by_id, by_name) values (p_org, left(p ->> 'what', 200), me.user_id, me.name);
  return '{}';
end $$;

-- The keys for the dispatcher itself. Without what may go to sessions, because it never needs that.
create function public.factory_keys() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(c.kind || ':' || c.name, v.decrypted_secret), '{}') from private.connections c join vault.decrypted_secrets v on v.id = c.secret where c.kind <> 'key'
$$;
-- What a session may use: only while its run is alive, and only what is meant for its project.
create function public.factory_session_keys(p_project text, p_run text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.claims c where c.key = p_run and c.project = p_project and c.state in ('starting', 'running')) then return null; end if;
  update private.connections c set heard_at = now() where c.kind = 'key' and c.sessions and (c.project is null or c.project = p_project);
  return (select coalesce(jsonb_object_agg(c.name, v.decrypted_secret), '{}') from private.connections c join vault.decrypted_secrets v on v.id = c.secret where c.kind = 'key' and c.sessions and (c.project is null or c.project = p_project));
end $$;
-- A service has knocked with the right signature, so the page can say when it was last heard. Not more than once in five minutes.
create function public.factory_heard(p_kind text) returns void language sql security definer set search_path = '' as $$
  update private.connections set heard_at = now() where kind = p_kind and (heard_at is null or heard_at < now() - interval '5 minutes')
$$;
revoke all on function public.my_orgs(), public.factory_desk(uuid, text, text, jsonb), public.factory_keys(), public.factory_session_keys(text, text), public.factory_heard(text), private.keep_secret(text, text), private.keep_log() from public, anon, authenticated, service_role;
grant execute on function public.my_orgs() to authenticated;
grant execute on function public.factory_desk(uuid, text, text, jsonb), public.factory_keys(), public.factory_session_keys(text, text), public.factory_heard(text) to service_role;
