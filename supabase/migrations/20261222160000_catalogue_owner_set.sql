-- R-18: catalogue CPU grew with the number of ACTIVE listings (about 1.5 ms per 1,000, independent of
-- the 25 rows returned; docs/ga/PERF_REALISTIC_VOLUME_20261221.md). The cause:
-- private.unconfirmed_listing_owner_ids() read every active listing on every catalogue request, and
-- the embedded *_details read rule evaluates the listing rule a second time.
--
-- Who can see what does NOT change. Listings of others stay visible only when their owner is a
-- confirmed member: an auth.users row with a confirmed, non-blank email (not anonymous, where the
-- platform has that column) AND a profiles row. The rule now asks for that set directly (an
-- allow-list) instead of a deny-list built from the listings. The set depends on the number of
-- members, not of listings, and still covers the cases the deny-list covered: an unconfirmed,
-- blank-email or anonymous owner, an owner with no profile, an owner with no auth.users row
-- (impossible through the foreign keys, possible after a broken restore).
-- tests/visibility-rules.test.mjs compares it with the original per-row rule for every reader.
--
-- Not changed on purpose: the *_details read rules still evaluate the listing's own rule.
-- Letting them check only that the listing id exists would expose details of hidden listings.
--
-- Plus a partial index for the catalogue's ORDER BY created_at DESC, id over active rows of one kind.
-- unconfirmed_listing_owner_ids() stays (rollback and acceptance probes use it).
begin;
set local lock_timeout = '3s';

do $do$
declare v_anonymous text := case when exists (
    select 1 from pg_catalog.pg_attribute where attrelid = 'auth.users'::regclass and attname = 'is_anonymous' and not attisdropped)
  then ' and not coalesce(u.is_anonymous, false)' else '' end;
begin
  execute format($f$
    create function private.confirmed_member_ids() returns setof uuid
    language sql stable security definer set search_path = '' as $fn$
      select p.id from public.profiles p join auth.users u on u.id = p.id
       where u.email_confirmed_at is not null and nullif(btrim(coalesce(u.email, '')), '') is not null%s;
    $fn$ $f$, v_anonymous);
end $do$;

revoke all on function private.confirmed_member_ids() from public, anon, authenticated, service_role;
-- Evaluated inside row security on behalf of signed-in readers; the private schema is not exposed by the API.
grant execute on function private.confirmed_member_ids() to authenticated;

alter policy listings_read_member_catalogue_or_owned on public.listings
  using (owner_id = (select auth.uid())
         or (audience = any ((select private.current_user_audiences())::public.content_audience[])
             and status = 'active'::public.listing_status
             and review_status in ('not_required', 'approved')
             and owner_id in (select private.confirmed_member_ids())));

-- The catalogue filters on kind. PostgreSQL may apply a reader's filter BEFORE row security only if its
-- operator is leakproof; enum equality is not (text equality is). So with 20,000 listings every active
-- row went through the rules before the 25 newest were picked. kind_key is kind as text, maintained by
-- the database; the catalogue filters on it, the index serves its order, and the scan stops after the
-- first visible rows. Rules are unchanged: every returned row still passes them.
alter table public.listings add column kind_key text generated always as (case kind
  when 'housing' then 'housing' when 'marketplace' then 'marketplace' when 'trip' then 'trip'
  when 'job' then 'job' when 'event' then 'event' when 'post' then 'post' end) stored not null;
-- NOT NULL: a new listing_kind value without a branch here fails on insert instead of silently
-- disappearing from the catalogue (tests/visibility-rules.test.mjs checks kind_key = kind::text).
create index listings_kind_key_recent_idx on public.listings (kind_key, created_at desc, id);
commit;
