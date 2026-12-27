-- Change: the clock also knocks when an access to GitHub has to go back, so that it does not wait for the next ticket
-- Date: 2026-12-28
create or replace function private.something_open() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.outbox where next_at <= now()) or exists (select 1 from private.inbox where next_at <= now()) -- also while the factory is switched off
    or exists (select 1 from private.sign_ins where secret is not null and expires_at <= now())
    or exists (select 1 from private.factory f where f.enabled and (f.last_full is null or f.last_full < now() - interval '1 hour' or (select again from private.turn)
      or exists (select 1 from private.claims where state = 'starting' and made_at < now() - interval '5 minutes')))
$$;
