-- Change: ClickUp and GitHub can be connected with their own sign-in page instead of a typed key
-- Date: 2026-12-28
-- A sign-in that has begun is kept as a fingerprint for ten minutes, belongs to one person and works once. GitHub's access is only needed until
-- the repositories are chosen: it lies in the vault for a quarter of an hour at most, and then the service gives it back to GitHub.
alter table private.connections drop constraint connections_kind_check;
alter table private.connections add constraint connections_kind_check check (kind in ('clickup', 'clickup-hook', 'clickup-bot', 'clickup-app', 'github-hook', 'github-app', 'routine', 'key'));
create table private.sign_ins (hash text primary key, org text not null references public.orgs, user_id uuid not null, provider text not null check (provider in ('clickup', 'github')),
  verifier text, back text, /* an access that waits for the choice */ secret uuid, expires_at timestamptz not null);
alter table private.sign_ins enable row level security;
revoke all on private.sign_ins from public, anon, authenticated, service_role;

-- The caller is the service, which has checked the person's sign-in here. The same people may do this as may use the desk.
create function public.factory_sign_in(p_user uuid, p_org text, p_do text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path = '' as $$
declare s private.sign_ins; n text;
begin
  if not exists (select 1 from public.members where org = p_org and user_id = p_user and active and may_connect) or exists (select 1 from private.factory where org <> p_org) then return '{"refused": true}'; end if;
  if p_do = 'start' then
    delete from private.sign_ins where secret is null and (expires_at < now() or user_id = p_user and provider = p ->> 'provider'); -- the last one begun is the one that counts
    insert into private.sign_ins (hash, org, user_id, provider, verifier, back, expires_at) values (p ->> 'hash', p_org, p_user, p ->> 'provider', p ->> 'verifier', p ->> 'back', now() + interval '10 minutes'); return '{}';
  elsif p_do = 'take' then -- works once, and only for the person who began
    delete from private.sign_ins where hash = p ->> 'hash' and org = p_org and user_id = p_user and secret is null and expires_at > now() returning * into s;
    return case when found then jsonb_build_object('provider', s.provider, 'verifier', s.verifier, 'back', s.back) else '{}'::jsonb end;
  elsif p_do = 'hold' then
    update private.sign_ins set expires_at = now() where org = p_org and user_id = p_user and secret is not null and expires_at > now(); n := 'held:' || gen_random_uuid();
    insert into private.sign_ins (hash, org, user_id, provider, secret, expires_at) values (n, p_org, p_user, 'github', vault.create_secret(p ->> 'value', 'sign-in:' || n), now() + interval '15 minutes'); return '{}';
  elsif p_do = 'held' then
    return coalesce((select jsonb_build_object('value', v.decrypted_secret) from private.sign_ins i join vault.decrypted_secrets v on v.id = i.secret where i.org = p_org and i.user_id = p_user and i.expires_at > now()), '{}');
  elsif p_do = 'late' then update private.sign_ins set expires_at = now() where org = p_org and user_id = p_user and secret is not null and expires_at > now(); return '{}';
  end if;
  raise exception 'Unknown request for a sign-in';
end $$;
-- What GitHub has to take back. The service names each one that is done. After a day it is forgotten here in any case.
create function public.factory_left_over(p_gone text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  with gone as (delete from private.sign_ins where secret is not null and (hash = p_gone or expires_at < now() - interval '1 day') returning secret) delete from vault.secrets v using gone where v.id = gone.secret;
  return (select coalesce(jsonb_agg(jsonb_build_object('hash', i.hash, 'value', v.decrypted_secret)), '[]') from private.sign_ins i join vault.decrypted_secrets v on v.id = i.secret where i.expires_at <= now());
end $$;
revoke all on function public.factory_sign_in(uuid, text, text, jsonb), public.factory_left_over(text) from public, anon, authenticated, service_role;
grant execute on function public.factory_sign_in(uuid, text, text, jsonb), public.factory_left_over(text) to service_role;
