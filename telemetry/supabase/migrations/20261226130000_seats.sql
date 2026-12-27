-- Change: The list of Claude seats, for the dashboard
-- Date: 2026-12-26
-- One row for each engineer whose Claude account the factory may use. The capacity list in ClickUp stays the source;
-- what a seat is busy with is counted here from the claims, so it is right at any moment.

create table public.seats (
  org text not null references public.orgs, id text not null, name text not null, projects text[] not null default '{}',
  available boolean not null, paused boolean not null, teams int not null, points int not null, reserved int not null default 0,
  -- Environments for which no key to start this seat's sessions was saved.
  missing text[] not null default '{}',
  busy_teams int not null default 0, busy_points int not null default 0, rests_until timestamptz,
  primary key (org, id));
alter table public.seats enable row level security;
create policy read_seats on public.seats for select to authenticated using (private.is_member(org));
revoke all on public.seats from public, anon, authenticated;
grant select on public.seats to authenticated;
alter publication supabase_realtime add table public.seats;

-- The same rules as in automation/dispatch.ts: every claim that is not released holds its place; after a refusal by Claude the seat rests for half an hour.
create function private.count_seat(p_id text) returns void language sql security definer set search_path = '' as $$
  update public.seats s set busy_teams = n.teams, busy_points = n.points, rests_until = n.rests
  from (select count(*) filter (where state <> 'released')::int as teams, coalesce(sum((claim ->> 'weight')::int) filter (where state <> 'released'), 0)::int as points,
    max((claim ->> 'refused')::timestamptz) + interval '30 minutes' as rests from private.claims where claim ->> 'engineer' = p_id) n
  where s.id = p_id and (s.busy_teams, s.busy_points, s.rests_until) is distinct from (n.teams, n.points, n.rests)
$$;
create function private.claim_counts() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform private.count_seat(new.claim ->> 'engineer'); return null; end $$;
create trigger claims_count after insert or update on private.claims for each row execute function private.claim_counts();

-- The whole list at once. Only what differs is written, so that nobody is told of a change that is none.
create function public.factory_seats(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare o text; x jsonb;
begin
  select org into strict o from private.factory;
  delete from public.seats s where s.org = o and not exists (select 1 from jsonb_array_elements(p) e where e ->> 'id' = s.id);
  for x in select * from jsonb_array_elements(p) loop
    insert into public.seats as s (org, id, name, projects, available, paused, teams, points, reserved, missing)
    values (o, x ->> 'id', x ->> 'name', array(select jsonb_array_elements_text(x -> 'projects')), (x ->> 'available')::boolean, (x ->> 'paused')::boolean,
      (x ->> 'teams')::int, (x ->> 'points')::int, (x ->> 'reserved')::int, array(select jsonb_array_elements_text(x -> 'missing')))
    on conflict (org, id) do update set (name, projects, available, paused, teams, points, reserved, missing)
      = (excluded.name, excluded.projects, excluded.available, excluded.paused, excluded.teams, excluded.points, excluded.reserved, excluded.missing)
      where (s.name, s.projects, s.available, s.paused, s.teams, s.points, s.reserved, s.missing)
        is distinct from (excluded.name, excluded.projects, excluded.available, excluded.paused, excluded.teams, excluded.points, excluded.reserved, excluded.missing);
    perform private.count_seat(x ->> 'id');
  end loop;
end $$;
revoke all on function public.factory_seats(jsonb), private.count_seat(text), private.claim_counts() from public, anon, authenticated;
grant execute on function public.factory_seats(jsonb) to service_role;
