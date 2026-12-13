begin;
-- Non-destructive: removes the shutdown checks only. No row is read or changed.
drop trigger c_employer_shutdown on public.conversations;
drop trigger c_employer_shutdown on public.job_applications;
drop function private.refuse_hidden_employer_listing();
drop policy a_employer_shutdown on public.listings;
drop function private.employer_listing_hidden(uuid);
commit;
