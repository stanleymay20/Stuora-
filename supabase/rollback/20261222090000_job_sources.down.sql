-- Rollback of 20261222090000_job_sources: switch the feature off, KEEP the provenance.
-- Drops only the RPC. The ledger (private.listing_origin) and its recording triggers stay, so listings
-- created while rolled back are still recorded and a reapply loses nothing. The app falls back to
-- is_employer_job (verified label only) when job_sources is missing.
--
-- Removing the ledger itself destroys provenance that cannot be rebuilt (after a reapply, every job
-- without an employer vacancy row would become 'unknown', never 'community', but history is lost).
-- That is a separate destructive step: export the table first, keep the export with the encrypted
-- backups, and only with the owner's explicit approval:
--   drop trigger listings_record_job_origin on public.listings;
--   drop trigger employer_jobs_record_origin on private.employer_jobs;
--   drop table private.listing_origin;  -- and the three private functions
begin;
set local lock_timeout = '3s';
drop function if exists public.job_sources(uuid[]);
commit;
