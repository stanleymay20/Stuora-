begin;
-- Refuse destructive teardown if any application exists. Close the server window
-- and preserve data for a forward fix instead.
lock table private.employer_requests in access exclusive mode;
do $$ begin
  if exists(select from private.employer_requests) then
    raise exception 'Employer data exists. Refusing destructive rollback.';
  end if;
end $$;
drop function public.export_my_data();
alter function private.export_my_data() set schema public;
grant execute on function public.export_my_data() to authenticated;
drop trigger employer_publication_check on public.listings;
drop function private.check_employer_publication();
drop trigger employer_address_changed on auth.users;
drop function private.end_employer_access(), public.request_employer_review(text,text),
  public.employer_requests(boolean), public.decide_employer(uuid,text),
  public.submit_employer_job(uuid,public.content_audience,text,text,text,text,text),
  public.is_employer_job(uuid);
drop table private.employer_jobs, private.employer_requests;
drop function private.employer_enabled();
drop table private.employer_window;
commit;
