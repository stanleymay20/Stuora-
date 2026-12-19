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
commit;
