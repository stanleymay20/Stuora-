-- Safe with the function deployed: VBB cache writes fail again and are logged, searches still work.
begin;
set local lock_timeout = '3s';
delete from private.external_cache where provider in ('vbb-trip', 'vbb-place', 'vbb-pause');
alter table private.external_cache drop constraint external_cache_vbb_no_typed_text;
alter table private.external_cache drop constraint external_cache_provider_check;
alter table private.external_cache add constraint external_cache_provider_check
  check (provider in ('nominatim', 'ticketmaster', 'adzuna', 'bundesagentur'));
commit;
