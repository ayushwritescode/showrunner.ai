-- Change: every run gets its own key for its reports
-- Date: 2026-12-28
-- One start of a session makes one key. It is good for the ticket and the attempt of that run and for nothing else, so nobody has to
-- put keys into the environments at Claude any more. The keys of a whole project go on working until they expire.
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
