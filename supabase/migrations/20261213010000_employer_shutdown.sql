begin;
-- Audit E-04 (reported by Codex): closing the employer window removed the badge
-- but left employer-originated vacancies readable and open to new applications.
-- While no window is open, an employer vacancy is hidden from everyone except
-- its owner, and no new application or conversation can attach to it. Nothing
-- is deleted or rewritten: status, moderation state and existing applications
-- are untouched, and reopening a window restores visibility. Member-posted jobs
-- have no employer_jobs row and are unaffected.
create function private.employer_listing_hidden(p_listing uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from private.employer_jobs j where j.listing_id = p_listing)
     and not private.employer_enabled();
$$;
revoke all on function private.employer_listing_hidden(uuid) from public, anon, authenticated, service_role;
-- Evaluated inside listings RLS on behalf of signed-in readers.
grant execute on function private.employer_listing_hidden(uuid) to authenticated;

create policy a_employer_shutdown on public.listings as restrictive for select to authenticated
  using (owner_id = (select auth.uid()) or not private.employer_listing_hidden(id));

create function private.refuse_hidden_employer_listing() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_listing uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
begin
  if v_listing is not null and private.employer_listing_hidden(v_listing) then
    raise exception 'This vacancy is not currently available' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.refuse_hidden_employer_listing() from public, anon, authenticated, service_role;
create trigger c_employer_shutdown before insert on public.job_applications
  for each row execute function private.refuse_hidden_employer_listing('job_listing_id');
create trigger c_employer_shutdown before insert on public.conversations
  for each row execute function private.refuse_hidden_employer_listing('listing_id');
commit;
