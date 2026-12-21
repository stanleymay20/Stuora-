-- R-15. A suspension closes the member's listings (moderate_report). Lifting it keeps them closed
-- (owner decision, 21 December): the member decides per listing whether it goes back online.
-- Recorded here: which listings were closed while their owner was suspended. Only those can be
-- republished, only by their owner, only while not suspended; jobs, trips and events go back to review.
-- Employer vacancies are excluded (they have their own review). No other listing can be reopened.
begin;
set local lock_timeout = '3s';
do $do$ begin
  if (select md5(prosrc) from pg_catalog.pg_proc where oid = 'private.enforce_listing_integrity()'::regprocedure) <> 'cebb5e1181b149faab2149cb09111797'
     or (select md5(prosrc) from pg_catalog.pg_proc where oid = 'public.lift_suspension(uuid,text)'::regprocedure) <> '4a1e447bd73ef185cb4b506426e6d5b9' then
    raise exception 'enforce_listing_integrity or lift_suspension is not the reviewed version; compare before replacing it' using errcode = '55000';
  end if;
end $do$;

create table private.suspension_closed_listings (
  listing_id uuid primary key references public.listings(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  closed_at timestamptz not null default now()
);
create index suspension_closed_listings_owner_idx on private.suspension_closed_listings (owner_id);
alter table private.suspension_closed_listings enable row level security;
revoke all on private.suspension_closed_listings from public, anon, authenticated, service_role;

create function private.remember_suspension_closed_listing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status <> 'closed'::public.listing_status and new.status = 'closed'::public.listing_status
     and private.is_suspended(new.owner_id)
     -- Employer vacancies go back through employer review, never through this member path.
     and not exists (select 1 from private.employer_jobs j where j.listing_id = new.id) then
    insert into private.suspension_closed_listings (listing_id, owner_id) values (new.id, new.owner_id) on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function private.remember_suspension_closed_listing() from public, anon, authenticated, service_role;
create trigger z_remember_suspension_closed after update of status on public.listings
  for each row execute function private.remember_suspension_closed_listing();

-- Unchanged except for one exception to "cannot be reopened": inside a trusted function (running as
-- the table owner, which no member session is) that has marked exactly this listing.
create or replace function private.enforce_listing_integrity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.currency is distinct from 'EUR' then
    raise exception 'Only EUR listings are supported' using errcode = '23514';
  end if;
  if (select auth.uid()) is not null
     and current_user <> pg_catalog.pg_get_userbyid((select relowner from pg_catalog.pg_class where oid = tg_relid))
     and new.kind not in ('housing'::public.listing_kind,'marketplace'::public.listing_kind) then
    raise exception 'This category is not yet accepting student submissions' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
  elsif tg_op = 'UPDATE' then
    -- Students cannot unarchive a closed listing by updating status directly.
    if (select auth.uid()) is not null
       and old.status = 'closed'::public.listing_status
       and new.status <> 'closed'::public.listing_status
       and not (current_user = pg_catalog.pg_get_userbyid((select relowner from pg_catalog.pg_class where oid = tg_relid))
                and current_setting('gismate.republish_listing', true) = old.id::text) then
      raise exception 'Archived listing cannot be reopened'
        using errcode = '42501';
    end if;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

create function public.my_republishable_listings() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select s.listing_id from private.suspension_closed_listings s
   where s.owner_id = (select auth.uid()) and not private.is_suspended((select auth.uid()));
$$;
revoke all on function public.my_republishable_listings() from public, anon;
grant execute on function public.my_republishable_listings() to authenticated;

create function public.republish_listing_after_suspension(p_listing uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := (select auth.uid()); v_listing public.listings%rowtype;
begin
  if v_actor is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if private.is_suspended(v_actor) then raise exception 'Your GISMATE account is suspended' using errcode = '42501'; end if;
  select * into v_listing from public.listings where id = p_listing for update;
  if not found or v_listing.owner_id <> v_actor or v_listing.status <> 'closed'::public.listing_status
     or not exists (select 1 from private.suspension_closed_listings s where s.listing_id = p_listing and s.owner_id = v_actor)
     or exists (select 1 from private.employer_jobs j where j.listing_id = p_listing) then
    raise exception 'This listing cannot be republished' using errcode = '42501';
  end if;
  perform pg_catalog.set_config('gismate.republish_listing', p_listing::text, true);
  update public.listings set status = 'active'::public.listing_status,
    review_status = case when kind in ('job','trip','event') then 'pending' else review_status end,
    reviewed_at = case when kind in ('job','trip','event') then null else reviewed_at end
   where id = p_listing;
  perform pg_catalog.set_config('gismate.republish_listing', '', true);
  delete from private.suspension_closed_listings where listing_id = p_listing;
end $$;
revoke all on function public.republish_listing_after_suspension(uuid) from public, anon;
grant execute on function public.republish_listing_after_suspension(uuid) to authenticated;

-- Unchanged except for the closing sentence when listings were closed by the suspension.
create or replace function public.lift_suspension(p_user uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_moderator(actor) then
    raise exception 'Moderator access required' using errcode = '42501';
  end if;
  if p_user = actor then
    raise exception 'Moderators cannot lift their own suspension' using errcode = '42501';
  end if;
  if p_user is null or char_length(v_reason) not between 10 and 1000 then
    raise exception 'A reason of 10 to 1000 characters is required' using errcode = '22023';
  end if;
  delete from public.account_suspensions where user_id = p_user;
  if not found then raise exception 'Account is not suspended' using errcode = '22023'; end if;
  delete from private.suspended_identities where email_sha256 = private.email_fingerprint(p_user);
  delete from private.blocked_mailboxes where reason = 'suspension' and source_user = p_user;
  insert into public.moderation_notices (user_id, kind, message)
  values (p_user, 'suspension_lifted', left('Your GISMATE account suspension was lifted. ' || v_reason
    || case when exists (select 1 from private.suspension_closed_listings s where s.owner_id = p_user)
            then ' Listings closed during the suspension stay closed. You can republish each one from your account page.' else '' end, 1500));
end;
$$;
commit;
