begin;
-- Non-destructive: removes the checks only. Revoked requests stay revoked and
-- withdrawn vacancies stay pending; no row is deleted or rewritten.
drop trigger z_employer_withdraw on private.employer_requests;
drop function private.withdraw_employer_jobs();
drop trigger z_employer_reclassified on public.institution_email_domains;
drop function private.revoke_reclassified_employers();
drop trigger a_employer_domain on private.employer_requests;
drop function private.check_employer_domain();
drop function private.employer_domain_allowed(text);
commit;
