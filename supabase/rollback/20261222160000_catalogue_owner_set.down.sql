-- Rollback of 20261222160000: restores the deny-list rule of 20261219060000 exactly.
begin;
set local lock_timeout = '3s';
alter policy listings_read_member_catalogue_or_owned on public.listings
  using (owner_id = (select auth.uid())
         or (audience = any ((select private.current_user_audiences())::public.content_audience[])
             and status = 'active'::public.listing_status
             and review_status in ('not_required', 'approved')
             and owner_id not in (select private.unconfirmed_listing_owner_ids())));
drop index if exists public.listings_kind_key_recent_idx;
alter table public.listings drop column if exists kind_key;
drop function if exists private.confirmed_member_ids();
commit;
