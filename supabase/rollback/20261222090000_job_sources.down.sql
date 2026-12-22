-- Rollback of 20261222090000_job_sources. The app falls back to is_employer_job (verified label only).
begin;
set local lock_timeout = '3s';
drop function public.job_sources(uuid[]);
drop trigger employer_jobs_record_origin on private.employer_jobs;
drop function private.record_employer_origin();
drop table private.employer_listing_origin;
commit;
