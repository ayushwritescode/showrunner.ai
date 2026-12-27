-- Change: A ticket selects its environment; an incident can be investigated before a person looks
-- Date: 2026-12-26
-- Environments with their repositories, what a project normally uses, and the switch for investigations. Read through the settings.

-- {"shop": ["Owner/repo", ...], ...}: the same repositories as the routine of that environment has in Claude.
alter table private.factory add column environments jsonb not null default '{}' check (jsonb_typeof(environments) = 'object'),
  add column investigate boolean not null default false, add column investigations_a_day int not null default 5 check (investigations_a_day between 0 and 50);
-- What a person chose for all tickets of this project. Empty: the agent chooses for each ticket.
alter table private.factory_projects add column environment text;
