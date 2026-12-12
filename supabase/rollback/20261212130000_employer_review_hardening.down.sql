begin;
-- Non-destructive: removes the two checks only. Withdrawn vacancies stay pending.
drop trigger z_employer_withdraw on private.employer_requests;
drop function private.withdraw_employer_jobs();
drop trigger a_employer_domain on private.employer_requests;
drop function private.check_employer_domain();
commit;
