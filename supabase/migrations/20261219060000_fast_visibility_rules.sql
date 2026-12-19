-- Browsing or searching listings ran three SECURITY DEFINER functions for EVERY listing row:
-- PostgreSQL must finish the row-security rules before it may use filters such as kind, city
-- or title. With 20,000 listings one empty search took seconds (tests/load/db-load.sh).
--
-- Who can see what does not change. Each rule now asks the same question once per query:
--   audience   which audiences can this reader see?        (was: per row)
--   owner      which listing owners are NOT confirmed?     (was: per row; normally none)
--   suspended  which accounts are suspended?               (was: per row)
--   vacancies  the employer-window check runs for jobs only; a new foreign key guarantees that
--              only jobs can be employer vacancies.
-- The id lists are sets, so lookups are hashed: many suspended accounts do not slow a query down.
-- tests/visibility-rules.test.mjs compares old and new rules for every kind of reader.
-- The old functions stay: other functions and the rollback use them.
begin;
set local lock_timeout = '3s';

create function private.current_user_audiences() returns public.content_audience[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when private.current_user_is_member() then 'members'::public.content_audience end,
    case when private.current_user_is_verified_student() then 'verified_students'::public.content_audience end], null);
$$;

create function private.suspended_user_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select s.user_id from public.account_suspensions s;
$$;

-- Owners of ACTIVE listings (the only ones other people can see) who are not confirmed members: exactly the owners for whom the original
-- private.is_eligible_listing_owner answers false, including an owner with no auth.users or
-- profiles row at all. Starts from the listings, so a missing account is hidden, not shown.
-- is_anonymous is read only where the platform has it (hosted Supabase does).
do $do$
declare v_anonymous text := case when exists (
    select 1 from pg_catalog.pg_attribute where attrelid = 'auth.users'::regclass and attname = 'is_anonymous' and not attisdropped)
  then ' and not coalesce(u.is_anonymous, false)' else '' end;
begin
  execute format($f$
    create function private.unconfirmed_listing_owner_ids() returns setof uuid
    language sql stable security definer set search_path = '' as $fn$
      select o.owner_id from (select distinct l.owner_id from public.listings l where l.status = 'active') o
       where not exists (
         select 1 from auth.users u join public.profiles p on p.id = u.id
          where u.id = o.owner_id and u.email_confirmed_at is not null and nullif(btrim(coalesce(u.email, '')), '') is not null%s);
    $fn$ $f$, v_anonymous);
end $do$;

-- Only a job can be an employer vacancy. The read rule below relies on it, so the database
-- enforces it on every write path, whoever writes: the pair (listing, 'job') must exist, and a
-- listing that is an employer vacancy cannot change kind.
alter table public.listings add constraint listings_id_kind_key unique (id, kind);
alter table private.employer_jobs add column listing_kind public.listing_kind not null default 'job' check (listing_kind = 'job');
alter table private.employer_jobs add constraint employer_jobs_listing_is_job
  foreign key (listing_id, listing_kind) references public.listings (id, kind) on delete cascade;

revoke all on function private.current_user_audiences(), private.suspended_user_ids(), private.unconfirmed_listing_owner_ids()
  from public, anon, authenticated, service_role;
-- Evaluated inside row security on behalf of signed-in readers; the private schema is not exposed by the API.
grant execute on function private.current_user_audiences(), private.suspended_user_ids(), private.unconfirmed_listing_owner_ids()
  to authenticated;

alter policy listings_read_member_catalogue_or_owned on public.listings
  using (owner_id = (select auth.uid())
         or (audience = any ((select private.current_user_audiences())::public.content_audience[])
             and status = 'active'::public.listing_status
             and review_status in ('not_required', 'approved')
             and owner_id not in (select private.unconfirmed_listing_owner_ids())));
alter policy a_employer_shutdown on public.listings
  using (owner_id = (select auth.uid()) or kind <> 'job'::public.listing_kind or not private.employer_listing_hidden(id));
alter policy student_groups_browse_members on public.student_groups
  using (owner_id = (select auth.uid()) or audience = any ((select private.current_user_audiences())::public.content_audience[]));
alter policy a_member_only_read on public.profiles
  using (id = (select auth.uid()) or discovery_audience = any ((select private.current_user_audiences())::public.content_audience[]));
alter policy profiles_read_consented_or_self on public.profiles
  using (id = (select auth.uid())
         or (is_discoverable and discoverable_consented_at is not null
             and id not in (select private.suspended_user_ids())));
commit;
