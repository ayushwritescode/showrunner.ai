-- Change: a ticket in the delivery list starts without a command, when this is switched on
-- Date: 2026-12-26
alter table private.factory add column automatic boolean not null default false;
comment on column private.factory.automatic is 'True: every queued ticket of the delivery list that names its project and its criteria starts by itself. False: only with the command Ready.';
