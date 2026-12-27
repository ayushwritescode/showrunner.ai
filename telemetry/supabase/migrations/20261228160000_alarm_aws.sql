-- Change: AWS has a way in of its own for its alarms, so that a new address for it silences nobody else
-- Date: 2026-12-28
alter table private.doors drop constraint doors_source_check;
alter table private.doors add constraint doors_source_check check (source in ('hand', 'datadog', 'aws'));
