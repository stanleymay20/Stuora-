-- VBB journey answers were never cached: the provider allow-list on private.external_cache
-- predates the VBB planner, so every write failed its CHECK and the Edge Function ignored
-- the error. Adds exactly the three names the planner uses. No data is changed.
-- The table is small and the lock is brief; lock_timeout makes a busy table fail the
-- migration instead of queueing requests behind it.
begin;
set local lock_timeout = '3s';
alter table private.external_cache drop constraint external_cache_provider_check;
alter table private.external_cache add constraint external_cache_provider_check
  check (provider in ('nominatim', 'ticketmaster', 'adzuna', 'bundesagentur', 'vbb-trip', 'vbb-place', 'vbb-pause'));
-- A student may type a home address. The function never stores it; this makes the database
-- refuse it too: VBB keys must be "<system>|<sha-256>", and a stored place must be a stop.
alter table private.external_cache add constraint external_cache_vbb_no_typed_text check (
  case provider
    when 'vbb-trip' then cache_key ~ '^(test|production)\|[0-9a-f]{64}$'
      and payload #>> '{from,kind}' = 'stop' and payload #>> '{to,kind}' = 'stop'
    when 'vbb-place' then cache_key ~ '^(test|production)\|[0-9a-f]{64}$' and payload ->> 'kind' = 'stop'
    when 'vbb-pause' then cache_key in ('test', 'production')
    else true
  end is true);
commit;
