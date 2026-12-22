-- U-15 provenance (review of #145): one bounded call that says, for the job cards a member can see,
-- whether each is a verified employer vacancy, a genuinely community-authored job, or neither can
-- be confirmed now ("unavailable"). A false verification is never read as community.
--
-- Provenance is recorded once, when an employer vacancy is created, in its own table that does not
-- follow the employer request: deleting or revoking a request can never turn its vacancies into
-- "community". Only listings the caller may already see are answered; any other id (unknown, hidden,
-- pending, closed, not a job) returns no row, so the call reveals nothing beyond the listing query.
begin;
set local lock_timeout = '3s';

create table private.employer_listing_origin (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  recorded_at timestamptz not null default now()
);
alter table private.employer_listing_origin enable row level security;
revoke all on private.employer_listing_origin from public, anon, authenticated;

insert into private.employer_listing_origin(listing_id) select listing_id from private.employer_jobs on conflict do nothing;

create function private.record_employer_origin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.employer_listing_origin(listing_id) values (new.listing_id) on conflict do nothing;
  return new;
end $$;
revoke all on function private.record_employer_origin() from public, anon, authenticated;
create trigger employer_jobs_record_origin after insert on private.employer_jobs
  for each row execute function private.record_employer_origin();

create function public.job_sources(p_listings uuid[]) returns table(listing_id uuid, source text)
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
      when o.listing_id is null then 'community'
      when private.employer_enabled() and e.state = 'approved' and e.applicant = l.owner_id
           and d.company_name = e.company and private.is_member(e.applicant) then 'employer'
      else 'unavailable'
    end
  from (select distinct u.id from unnest(p_listings) as u(id)) x
  join public.listings l on l.id = x.id
  left join public.job_details d on d.listing_id = l.id
  left join private.employer_listing_origin o on o.listing_id = l.id
  left join private.employer_jobs j on j.listing_id = l.id
  left join private.employer_requests e on e.request_id = j.request_id
  where l.kind = 'job' and l.status = 'active' and l.review_status = 'approved'
    and private.current_user_can_see(l.audience) and private.is_eligible_listing_owner(l.owner_id);
end $$;
revoke all on function public.job_sources(uuid[]) from public, anon;
grant execute on function public.job_sources(uuid[]) to authenticated;
commit;
