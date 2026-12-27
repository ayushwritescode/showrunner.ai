-- Change: Every change of a table in the two service functions says which rows it means
-- Date: 2026-12-28
-- Supabase refuses an update without a condition when it comes through its API, also inside a function. These tables hold one row, so the
-- condition changes nothing else. Only the named statements are replaced; owner and rights of the functions stay as they are.

do $do$
declare
  f regprocedure; d text; x text[];
begin
  f := 'public.factory_store(text, jsonb)'::regprocedure; d := pg_get_functiondef(f);
  foreach x slice 1 in array array[
    ['update private.turn set again = true;', 'update private.turn set again = true where true;'],
    ['(secs => (p ->> ''seconds'')::int), again = false;', '(secs => (p ->> ''seconds'')::int), again = false where true;'],
    ['update private.turn set again = false;', 'update private.turn set again = false where true;'],
    ['again = t.again or coalesce((p ->> ''failed'')::boolean, false);', 'again = t.again or coalesce((p ->> ''failed'')::boolean, false) where true;'],
    ['update private.factory set last_full = now();', 'update private.factory set last_full = now() where true;']]
  loop
    if position(x[1] in d) = 0 then raise exception 'Not found in factory_store: %', x[1]; end if;
    d := replace(d, x[1], x[2]);
  end loop;
  execute d;

  f := 'public.factory_desk(uuid, text, text, jsonb)'::regprocedure; d := pg_get_functiondef(f);
  if position('enabled = coalesce((s ->> ''enabled'')::boolean, enabled);' in d) = 0 then raise exception 'Not found in factory_desk'; end if;
  execute replace(d, 'enabled = coalesce((s ->> ''enabled'')::boolean, enabled);', 'enabled = coalesce((s ->> ''enabled'')::boolean, enabled) where org = p_org;');
end $do$;
