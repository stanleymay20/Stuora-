-- R-15. A suspension closes the member's listings (moderate_report). Lifting it keeps them closed
-- (owner decision, 21 December): the member decides per listing whether it goes back online.
-- Recorded here: which listings were actually closed by the moderator's suspension action. Only those can be
-- republished, only by their owner, only while not suspended; jobs, trips and events go back to review.
-- Employer vacancies are excluded (they have their own review). No other listing can be reopened.
begin;
set local lock_timeout = '3s';
do $do$ begin
  if (select md5(prosrc) from pg_catalog.pg_proc where oid = 'private.enforce_listing_integrity()'::regprocedure) <> 'cebb5e1181b149faab2149cb09111797'
     or (select md5(prosrc) from pg_catalog.pg_proc where oid = 'public.lift_suspension(uuid,text)'::regprocedure) <> '4a1e447bd73ef185cb4b506426e6d5b9'
     or (select md5(prosrc) from pg_catalog.pg_proc where oid = 'public.moderate_report(uuid,text,text)'::regprocedure) <> '3907d80573f7a3c69b637d14a4446422' then
    raise exception 'enforce_listing_integrity, lift_suspension or moderate_report is not the reviewed version; compare before replacing it' using errcode = '55000';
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
                and (current_setting('gismate.republish_listing', true) is not distinct from old.id::text)) then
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
  -- Same per-owner lock as suspension, lift and moderator removal. Check
  -- the suspension in a separate statement AFTER taking the lock.
  perform 1 from public.profiles where id = v_actor for update;
  if not found then raise exception 'This listing cannot be republished' using errcode = '42501'; end if;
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

-- Serialised with suspension and republish; add the closing sentence when records exist.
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
  perform 1 from public.profiles where id = p_user for update;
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
create or replace function public.moderate_report(p_report uuid, p_action text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  r public.reports;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_moderator(actor) then
    raise exception 'Moderator access required' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('dismiss', 'remove_content', 'suspend_user')
     or char_length(v_reason) not between 10 and 1000 then
    raise exception 'A decision and a reason of 10 to 1000 characters are required' using errcode = '22023';
  end if;
  select * into r from public.reports where id = p_report for update;
  if not found or r.status <> 'open' then
    raise exception 'Report is missing or already decided' using errcode = '22023';
  end if;
  if r.reported_user_id = actor or r.reporter_id = actor then
    raise exception 'Moderators cannot decide reports they are party to' using errcode = '42501';
  end if;

  if p_action = 'remove_content' then
    if r.listing_id is not null then
      -- Explicit takedown wins even if a suspension has already closed the listing.
      -- Lock the owner first, in the same order as suspension and republish.
      perform 1 from public.profiles p join public.listings l on l.owner_id = p.id
       where l.id = r.listing_id for update of p;
      delete from private.suspension_closed_listings where listing_id = r.listing_id;
      update public.listings set status = 'closed'::public.listing_status
       where id = r.listing_id and status <> 'closed'::public.listing_status;
    elsif r.group_message_id is not null then
      delete from public.student_group_messages where id = r.group_message_id;
    elsif r.message_id is not null then
      delete from public.messages where id = r.message_id;
    else
      raise exception 'A user report has no content to remove; suspend or dismiss instead' using errcode = '22023';
    end if;
  elsif p_action = 'suspend_user' then
    if r.reported_user_id is null then
      raise exception 'The reported account no longer exists' using errcode = '22023';
    end if;
    if (exists (select 1 from public.moderators m where m.user_id = r.reported_user_id)
        or private.is_platform_admin(r.reported_user_id)) and not private.is_platform_admin(actor) then
      raise exception 'Only a platform administrator can suspend staff accounts' using errcode = '42501';
    end if;
    -- Serialize with republishing and lifting even if all listings are already closed.
    perform 1 from public.profiles where id = r.reported_user_id for update;
    insert into public.account_suspensions (user_id, reason, suspended_by)
      values (r.reported_user_id, v_reason, actor)
      on conflict (user_id) do nothing;
    -- Record only transitions made by THIS suspension action. Closed or explicitly
    -- removed listings do not become eligible, and employer jobs never enter the ledger.
    with closed as (
      update public.listings set status = 'closed'::public.listing_status
       where owner_id = r.reported_user_id and status <> 'closed'::public.listing_status
       returning id, owner_id
    )
    insert into private.suspension_closed_listings(listing_id, owner_id)
    select c.id, c.owner_id from closed c
     where not exists (select 1 from private.employer_jobs j where j.listing_id = c.id)
    on conflict do nothing;
    update public.profiles set is_discoverable = false where id = r.reported_user_id;
  end if;

  update public.reports
     set status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
         decided_by = actor, decided_at = now(), decision = p_action, decision_reason = v_reason
   where id = p_report;

  -- Statement of reasons to the affected student (DSA Art. 17 style).
  if p_action <> 'dismiss' and r.reported_user_id is not null then
    insert into public.moderation_notices (user_id, report_id, kind, message)
    values (r.reported_user_id, r.id,
            case when p_action = 'suspend_user' then 'account_suspended' else 'content_action' end,
            left(case when p_action = 'suspend_user'
                      then 'Your GISMATE account has been suspended. Reason: '
                      else 'GISMATE moderators removed content you posted. Reason: ' end
                 || v_reason || ' You can contact GISMATE through the Imprint page to dispute this decision.', 1500));
  end if;
  -- Outcome to the reporter, without disclosing sanctions in detail.
  if r.reporter_id is not null then
    insert into public.moderation_notices (user_id, report_id, kind, message)
    values (r.reporter_id, r.id, 'report_outcome',
            case when p_action = 'dismiss'
                 then 'Thank you for your report. Moderators reviewed it and found no violation of the GISMATE rules.'
                 else 'Thank you for your report. Moderators reviewed it and took action.' end);
  end if;
end;
$$;
commit;
