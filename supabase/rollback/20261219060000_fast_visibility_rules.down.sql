-- Restores the per-row rules exactly. Visibility is the same either way; only speed changes.
begin;
set local lock_timeout = '3s';
alter policy listings_read_member_catalogue_or_owned on public.listings
  using (owner_id = (select auth.uid())
         or ((select private.current_user_can_see(audience))
             and status = 'active'::public.listing_status
             and review_status in ('not_required', 'approved')
             and private.is_eligible_listing_owner(owner_id)));
alter policy a_employer_shutdown on public.listings
  using (owner_id = (select auth.uid()) or not private.employer_listing_hidden(id));
alter policy student_groups_browse_members on public.student_groups
  using (owner_id = (select auth.uid()) or (select private.current_user_can_see(audience)));
alter policy a_member_only_read on public.profiles
  using (id = (select auth.uid()) or (select private.current_user_can_see(discovery_audience)));
alter policy profiles_read_consented_or_self on public.profiles
  using (id = (select auth.uid())
         or (is_discoverable and discoverable_consented_at is not null and not private.is_suspended(id)));
alter table private.employer_jobs drop constraint employer_jobs_listing_is_job;
alter table private.employer_jobs drop column listing_kind;
alter table public.listings drop constraint listings_id_kind_key;
drop function private.current_user_audiences();
drop function private.suspended_user_ids();
drop function private.unconfirmed_listing_owner_ids();
commit;
