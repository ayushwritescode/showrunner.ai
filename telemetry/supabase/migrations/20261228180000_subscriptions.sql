-- Change: the page Integrations lists what is subscribed: monitors, topics and chat channels
-- Date: 2026-12-28
create table private.subscriptions (
  org text not null references public.orgs, source text not null check (source in ('datadog', 'aws', 'chat')), ref text not null, name text not null,
  at timestamptz not null default now(), heard_at timestamptz, primary key (org, source, ref));
alter table private.subscriptions enable row level security;
revoke all on private.subscriptions from public, anon, authenticated, service_role;
-- An alarm came, or AWS confirmed or ended a subscription. Who holds only the key of the alarms cannot fill the list without end.
create function public.factory_subscribed(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare o text;
begin
  select org into o from private.factory; if o is null then return; end if;
  if coalesce((p ->> 'gone')::boolean, false) then delete from private.subscriptions where org = o and source = p ->> 'source' and ref = p ->> 'ref'; return; end if;
  update private.subscriptions set heard_at = now() where org = o and source = p ->> 'source' and ref = p ->> 'ref' and coalesce((p ->> 'heard')::boolean, false) and (heard_at is null or heard_at < now() - interval '5 minutes');
  if (select count(*) from private.subscriptions where org = o) < 500 then
    insert into private.subscriptions (org, source, ref, name, heard_at) values (o, p ->> 'source', p ->> 'ref', left(p ->> 'name', 200), case when (p ->> 'heard')::boolean then now() end) on conflict do nothing;
  end if;
end $$;
revoke all on function public.factory_subscribed(jsonb) from public, anon, authenticated;
grant execute on function public.factory_subscribed(jsonb) to service_role;
create or replace function public.factory_desk(p_user uuid, p_org text, p_do text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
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
      'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('source', u.source, 'name', u.name, 'at', u.at, 'heard_at', u.heard_at) order by u.source, u.name) from private.subscriptions u where u.org = p_org), '[]'),
      'alarm', exists (select 1 from private.doors where door = 'alarm' and revoked_at is null and expires_at > now()),
      'alarm_from', coalesce((select jsonb_agg(jsonb_build_object('source', o.source, 'heard_at', o.heard_at) order by o.source) from private.doors o where o.door = 'alarm' and o.revoked_at is null and o.expires_at > now()), '[]'), 'clock', exists (select 1 from private.doors where door = 'clock' and revoked_at is null and expires_at > now()) and exists (select 1 from vault.secrets where name = 'factory_clock'),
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
      thread_channel = case when s ? 'thread_channel' then nullif(s ->> 'thread_channel', '') else thread_channel end,
      kit = case when s ? 'kit' then nullif(s ->> 'kit', '') else kit end, environments = coalesce(s -> 'environments', environments), automatic = coalesce((s ->> 'automatic')::boolean, automatic),
      enabled = coalesce((s ->> 'enabled')::boolean, enabled) where org = p_org;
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
  for n in select jsonb_object_keys(coalesce(p -> 'subscriptions', '{}')) loop -- the whole list of one source at once; when each was last heard stays
    delete from private.subscriptions u where u.org = p_org and u.source = n and not exists (select 1 from jsonb_array_elements(p -> 'subscriptions' -> n) v where v ->> 'ref' = u.ref);
    insert into private.subscriptions as u (org, source, ref, name) select p_org, n, v ->> 'ref', left(v ->> 'name', 200) from jsonb_array_elements(p -> 'subscriptions' -> n) v on conflict (org, source, ref) do update set name = excluded.name;
  end loop;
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
  if p ? 'alarm' then -- one key for each way in, so that a new one for Datadog does not silence AWS
    n := coalesce(p -> 'alarm' ->> 'source', 'hand'); update private.doors set revoked_at = now() where door = 'alarm' and source = n and revoked_at is null;
    insert into private.doors (key_hash, door, expires_at, source) values (p -> 'alarm' ->> 'hash', 'alarm', now() + interval '1 year', n);
  end if;
  if p ? 'clock' then update private.doors set revoked_at = now() where door = 'clock' and revoked_at is null; insert into private.doors values (p -> 'clock' ->> 'hash', 'clock', now() + interval '10 years');
    perform private.keep_secret('factory_clock', p -> 'clock' ->> 'key'); end if;
  insert into private.connection_log (org, what, by_id, by_name) values (p_org, left(p ->> 'what', 200), me.user_id, me.name);
  return '{}';
end $$;
