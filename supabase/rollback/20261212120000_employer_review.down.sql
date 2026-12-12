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
-- auth.users belongs to supabase_auth_admin: the migration role may create a
-- trigger there (TRIGGER privilege) but only the owner may drop it. Keep the
-- trigger and make its function a no-op that references nothing dropped below,
-- so email changes keep working for every account after rollback.
create or replace function private.end_employer_access() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  return new;
end $$;
drop function public.request_employer_review(text,text),
  public.employer_requests(boolean), public.decide_employer(uuid,text),
  public.submit_employer_job(uuid,public.content_audience,text,text,text,text,text),
  public.is_employer_job(uuid);
drop table private.employer_jobs, private.employer_requests;
drop function private.employer_enabled();
drop table private.employer_window;
commit;
