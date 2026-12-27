-- Change: a bot account of ClickUp can answer in the thread of an alarm
-- Date: 2026-12-28
-- Its key is only used for these replies. Without it, or without the channel, nothing is written there.
alter table private.connections drop constraint connections_kind_check;
alter table private.connections add constraint connections_kind_check check (kind in ('clickup', 'clickup-hook', 'clickup-bot', 'github-hook', 'routine', 'key'));
alter table private.factory add column thread_channel text;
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
create or replace function public.factory_store(p_do text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare f private.factory; t private.turn; x jsonb; c private.credentials; refused jsonb := '[]'; n int; o text;
begin
  if p_do = 'who' then -- who is knocking: a door, or one project's session or GitHub
    select door into o from private.doors where key_hash = p ->> 'hash' and revoked_at is null and expires_at > now();
    if found then return jsonb_build_object('door', o); end if;
    select * into c from private.credentials where key_hash = p ->> 'hash' and revoked_at is null and expires_at > now();
    if not found then return '{}'; end if;
    if c.workflow is null then return jsonb_build_object('door', c.source, 'project', c.project); end if;
    -- The key of one run opens the door for that run only.
    select k.key into o from private.claims k where k.claim ->> 'workflow' = c.workflow and 'a' || (k.claim ->> 'attempt') = c.attempt;
    return case when found then jsonb_build_object('door', c.source, 'project', c.project, 'run', o) else '{}'::jsonb end;
  end if;
  select * into f from private.factory;
  if p_do = 'project' then -- which project a repository belongs to
    return coalesce((select jsonb_build_object('project', q.project, 'base', q.base, 'staging', q.staging, 'enabled', f.enabled) from private.factory_projects q where q.org = f.org and lower(q.repo) = lower(p ->> 'repo')), '{}'::jsonb);
  end if;
  if p_do = 'turn' then
    select * into t from private.turn for update;
    if t.until > now() and t.holder is distinct from (p ->> 'holder')::uuid then update private.turn set again = true where true; return '{"mine": false}'; end if;
    update private.turn set holder = (p ->> 'holder')::uuid, until = now() + make_interval(secs => (p ->> 'seconds')::int), again = false where true; return '{"mine": true}';
  end if;
  if p_do = 'rest' then
    select * into t from private.turn for update;
    if t.holder is distinct from (p ->> 'holder')::uuid then return '{"again": false}'; end if;
    if t.again and not coalesce((p ->> 'leave')::boolean, false) then update private.turn set again = false where true; return '{"again": true}'; end if;
    update private.turn set holder = null, until = '-infinity', again = t.again or coalesce((p ->> 'failed')::boolean, false) where true; return '{"again": false}';
  end if;
  if p_do = 'read' then
    if coalesce((p ->> 'full')::boolean, false) then update private.factory set last_full = now() where true; end if;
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
  if p_do = 'alarm_of' then return coalesce((select seen from private.alarms where seen ->> 'ticket' = p ->> 'ticket' order by seen ->> 'at' desc limit 1), 'null'); end if;
  if p_do = 'save' then -- everything that belongs together, or nothing
    if p ? 'holder' then
      select * into t from private.turn for update;
      if t.holder is distinct from (p ->> 'holder')::uuid or t.until <= now() then raise exception 'Another dispatcher has taken over'; end if;
    end if;
    if p ? 'claim' then
      insert into private.claims (key, claim) values (p -> 'claim' ->> 'key', p -> 'claim') on conflict do nothing; get diagnostics n = row_count;
      if n = 0 then return '{"saved": false}'; end if;
      if p ? 'sender' then
        insert into private.credentials (key_hash, org, project, source, workflow, attempt, expires_at)
          select p ->> 'sender', f.org, q.id, 'claude', p -> 'claim' ->> 'workflow', 'a' || (p -> 'claim' ->> 'attempt'), now() + interval '3 days'
          from public.projects q where q.org = f.org and q.id = p -> 'claim' ->> 'project';
      end if;
    end if;
    for x in select * from jsonb_array_elements(coalesce(p -> 'changes', '[]')) loop -- released is final
      update private.claims k set claim = k.claim || (x -> 'change') || jsonb_build_object('key', k.key, 'ticket', k.ticket, 'attempt', k.attempt) where k.key = x ->> 'key' and k.state <> 'released';
      -- The last words of a session still arrive after its place is free; a day later its key opens nothing.
      if x -> 'change' ->> 'state' = 'released' then
        update private.credentials s set expires_at = least(s.expires_at, now() + interval '1 day') from private.claims k
          where k.key = x ->> 'key' and s.org = f.org and s.source = 'claude' and s.workflow = k.claim ->> 'workflow' and s.attempt = 'a' || (k.claim ->> 'attempt');
      end if;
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
