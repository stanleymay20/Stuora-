-- U-15 provenance (reviews of #145 and #151): for the job cards a member can see, say whether each is
-- a verified employer vacancy, a job affirmatively posted through the member route ("community"),
-- or neither can be confirmed now ("unavailable"). A false verification is never read as community.
--
-- Provenance is affirmative and immutable:
--   * every new job listing is recorded as 'member' when it is inserted, and upgraded to 'employer'
--     when an employer vacancy row is created for it (submit_employer_job does both in one transaction);
--   * 'employer' never changes again, so revoking or deleting an employer request cannot turn a
--     vacancy into community; no other change is allowed;
--   * job listings that existed before this migration are recorded as 'employer' if they have an
--     employer vacancy row and otherwise as 'unknown' (shown as unavailable, never as community).
-- The ledger is kept by the rollback (only the RPC is dropped), so rollback and reapply lose nothing.
-- Rollout race: both tables are locked against writes BEFORE the triggers exist and the backfill
-- runs, in one transaction, so no vacancy created concurrently can be missed.
--
-- Idempotent: safe to reapply after the rollback (ledger and triggers kept, RPC recreated).
begin;
set local lock_timeout = '5s';
lock table public.listings, private.employer_jobs in share row exclusive mode;

create table if not exists private.listing_origin (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  origin text not null check (origin in ('member', 'employer', 'unknown')),
  recorded_at timestamptz not null default now()
);
alter table private.listing_origin enable row level security;
revoke all on private.listing_origin from public, anon, authenticated;

-- Only one change is ever allowed: member or unknown -> employer (a real employer vacancy row was
-- created for the listing). Nothing ever leaves 'employer', and nothing becomes 'member' later.
create or replace function private.guard_listing_origin() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.listing_id <> old.listing_id
     or not (old.origin in ('member', 'unknown') and new.origin = 'employer') then
    raise exception 'Listing provenance is immutable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guard_listing_origin() from public, anon, authenticated;
drop trigger if exists listing_origin_immutable on private.listing_origin;
create trigger listing_origin_immutable before update on private.listing_origin
  for each row execute function private.guard_listing_origin();

create or replace function private.record_member_job_origin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'job' then
    insert into private.listing_origin(listing_id, origin) values (new.id, 'member') on conflict (listing_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function private.record_member_job_origin() from public, anon, authenticated;
drop trigger if exists listings_record_job_origin on public.listings;
create trigger listings_record_job_origin after insert on public.listings
  for each row execute function private.record_member_job_origin();

create or replace function private.record_employer_job_origin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.listing_origin(listing_id, origin) values (new.listing_id, 'employer')
  on conflict (listing_id) do update set origin = 'employer' where private.listing_origin.origin <> 'employer';
  return new;
end $$;
revoke all on function private.record_employer_job_origin() from public, anon, authenticated;
drop trigger if exists employer_jobs_record_origin on private.employer_jobs;
create trigger employer_jobs_record_origin after insert on private.employer_jobs
  for each row execute function private.record_employer_job_origin();

-- Backfill under the locks above. Existing rows (a reapply) are left exactly as they are.
insert into private.listing_origin(listing_id, origin)
select l.id, case when exists (select 1 from private.employer_jobs j where j.listing_id = l.id) then 'employer' else 'unknown' end
from public.listings l where l.kind = 'job'
on conflict (listing_id) do nothing;

create or replace function public.job_sources(p_listings uuid[]) returns table(listing_id uuid, source text)
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if coalesce(cardinality(p_listings), 0) > 24 then
    raise exception 'At most 24 listings per call' using errcode = '22023';
  end if;
  if actor is null or not private.is_member(actor) then return; end if;
  return query
  select l.id,
    case
      when o.origin = 'member' then 'community'
      when o.origin = 'employer' and private.employer_enabled() and e.state = 'approved'
           and e.applicant = l.owner_id and d.company_name = e.company and private.is_member(e.applicant) then 'employer'
      else 'unavailable'
    end
  from (select distinct u.id from unnest(p_listings) as u(id)) x
  join public.listings l on l.id = x.id
  left join public.job_details d on d.listing_id = l.id
  left join private.listing_origin o on o.listing_id = l.id
  left join private.employer_jobs j on j.listing_id = l.id
  left join private.employer_requests e on e.request_id = j.request_id
  where l.kind = 'job' and l.status = 'active' and l.review_status = 'approved'
    and private.current_user_can_see(l.audience) and private.is_eligible_listing_owner(l.owner_id);
end $$;
revoke all on function public.job_sources(uuid[]) from public, anon;
grant execute on function public.job_sources(uuid[]) to authenticated;
commit;
