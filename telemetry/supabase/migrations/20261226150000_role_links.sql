-- What a role does in the team, whom it waits for and which skills it gets. Copied from the same files as the rest; nobody can change it here.
alter table public.library
  add column job text check (job in ('plans', 'builds', 'judges')),
  add column needs text[] not null default '{}',
  add column skills text[] not null default '{}';
