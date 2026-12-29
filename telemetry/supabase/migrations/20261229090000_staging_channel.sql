-- Change: a chat channel into which the bot writes staging's alarms itself
-- Date: 2026-12-29
alter table private.factory add column staging_channel text;
do $do$
declare f regprocedure := 'public.factory_desk(uuid, text, text, jsonb)'::regprocedure; d text := pg_get_functiondef(f); x text := 'thread_channel = case when s ? ''thread_channel'' then nullif(s ->> ''thread_channel'', '''') else thread_channel end,';
begin
  if position(x in d) = 0 then raise exception 'Not found in factory_desk'; end if;
  execute replace(d, x, x || ' staging_channel = case when s ? ''staging_channel'' then nullif(s ->> ''staging_channel'', '''') else staging_channel end,');
end $do$;
