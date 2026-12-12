-- Rollback for 20261209110000_open_member_access.sql (staging only).
-- Restores the GISMA-only rule exactly as 20261124100000/120000/130000,
-- 20261023013000 and 20261127090000 defined it. Content created by general
-- members stays in the database but becomes invisible to everyone but its
-- author, as under the GISMA-only release. Roll back
-- 20261209100000_institution_verification.down.sql afterwards, if required.
begin;

-- Student status recorded by the open-registration release (it was never
-- set to 'verified' before it, so lapsed verifications are reset too).
update public.profiles set student_status = 'unverified' where student_status = 'verified';

drop trigger if exists a_audience_guard on public.listings;
drop trigger if exists a_audience_guard on public.student_groups;
drop trigger if exists a_audience_guard on public.profiles;
drop trigger if exists b_audience_access on public.conversations;
drop trigger if exists b_audience_access on public.saved_listings;
drop trigger if exists b_audience_access on public.event_participants;
drop trigger if exists b_audience_access on public.trip_participants;
drop trigger if exists b_audience_access on public.job_applications;
drop trigger if exists b_audience_access on public.student_group_members;
drop trigger if exists b_audience_access on public.student_group_messages;
drop policy if exists a_group_audience_read on public.student_group_messages;
drop policy if exists a_group_audience_read on public.student_group_members;

drop policy if exists a_member_only_read on public.profiles;
drop policy if exists a_member_only_read on public.messages;
drop policy if exists a_member_only_read on public.student_group_messages;
drop policy if exists a_member_only_read on public.student_group_members;
drop policy if exists a_member_only_read on public.student_group_files;
drop policy if exists a_member_only_read on public.event_participants;
drop policy if exists a_member_only_read on public.job_applications;
drop policy if exists a_member_only_read on public.trip_participants;
drop policy if exists listings_read_member_catalogue_or_owned on public.listings;
drop policy if exists student_groups_browse_members on public.student_groups;
drop policy if exists partner_offers_student_access on public.student_benefits;

create policy a_student_only_read on public.profiles as restrictive for select to authenticated
  using (id = (select auth.uid()) or (select private.current_user_is_gisma_student()));
create policy a_student_only_read on public.messages as restrictive for select to authenticated
  using (sender_id = (select auth.uid()) or (select private.current_user_is_gisma_student()));
create policy a_student_only_read on public.student_group_messages as restrictive for select to authenticated
  using (author_id = (select auth.uid()) or (select private.current_user_is_gisma_student()));
create policy a_student_only_read on public.student_group_members as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or (select private.current_user_is_gisma_student()));
create policy a_student_only_read on public.student_group_files as restrictive for select to authenticated
  using (uploader_id = (select auth.uid()) or (select private.current_user_is_gisma_student()));
create policy a_student_only_read on public.job_applications as restrictive for select to authenticated
  using (applicant_id = (select auth.uid()) or (select private.current_user_is_gisma_student()));
create policy a_student_only_read on public.trip_participants as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or (select private.current_user_is_gisma_student()));
create policy a_student_only_read on public.event_participants as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or (select private.current_user_is_gisma_student()));

create policy listings_read_student_catalogue_or_owned on public.listings for select to authenticated
  using (owner_id = (select auth.uid())
         or ((select private.current_user_is_gisma_student())
             and status = 'active'::public.listing_status
             and review_status in ('not_required', 'approved')
             and private.is_eligible_listing_owner(owner_id)));

create policy student_groups_browse_students on public.student_groups for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.current_user_is_gisma_student()));

create policy partner_offers_student_access on public.student_benefits as restrictive
  for select to authenticated using (offer_kind is null or (select private.current_user_is_gisma_student()));

create or replace function private.is_quota_eligible(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_gisma_student(p_student);
$$;

create or replace function private.require_community_student() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_gisma_student(auth.uid()) then
    raise exception 'A confirmed GISMA student account is required' using errcode = '42501';
  end if;
end $$;

create or replace function private.reject_non_student_actor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if actor is null then return new; end if;

  if tg_table_name = 'profiles' then
    -- The profile does not exist yet on INSERT, so check the account itself.
    -- A non-student may still hide their own profile (and edit it while hidden).
    if private.has_gisma_student_email(actor)
       or (tg_op = 'UPDATE' and new.is_discoverable is false) then
      return new;
    end if;
  elsif private.is_gisma_student_account(actor) then
    return new;
  elsif tg_table_name = 'listings' and tg_op = 'UPDATE' then
    -- Nested IFs: PL/pgSQL may resolve new.<column> even when an AND would short-circuit.
    -- Moderators change other students' listings only through SECURITY DEFINER
    -- moderation functions (RLS limits direct updates to the owner), and staff
    -- moderators need not hold a GISMA address.
    if old.owner_id <> actor and private.is_moderator(actor) then
      return new;
    end if;
    -- The owner may archive a published listing and change nothing else.
    if old.status in ('active'::public.listing_status, 'reserved'::public.listing_status)
       and new.status = 'closed'::public.listing_status then
      if (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at') then
        return new;
      end if;
    end if;
  end if;

  raise exception 'A confirmed GISMA student account is required' using errcode = '42501';
end $$;

create or replace function public.can_read_student_group_files(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
     and private.is_gisma_student_account((select auth.uid()))
     and exists (
       select 1 from public.student_group_members m
       where m.group_id = p_group and m.user_id = (select auth.uid())
     )
     and not exists (
       select 1 from public.student_group_bans b
       where b.group_id = p_group and b.user_id = (select auth.uid())
     )
$$;

create or replace function public.hook_require_gisma_signup(event jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  if lower(btrim(coalesce(event -> 'user' ->> 'email', ''))) ~ '^[^@[:space:]]+@gisma-student[.]com$' then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'Use your GISMA student email address (@gisma-student.com).'));
end $$;

create or replace function public.consume_listing_photo_attempt(p_student uuid, p_listing uuid default null::uuid)
returns boolean language plpgsql security definer set search_path = '' as $function$
declare
  v_student_minute boolean;
  v_student_hour boolean;
begin
  if p_student is null then return false; end if;
  -- 0. Only eligible, unsuspended GISMA students may add student photos.
  if not private.is_gisma_student(p_student) then return false; end if;

  -- 1. The caller's own budget is always charged first. Abuse only ever
  --    exhausts the abuser's own windows.
  v_student_minute := private.bump_listing_photo_attempt('student_minute', p_student::text, 10, interval '1 minute');
  v_student_hour := private.bump_listing_photo_attempt('student_hour', p_student::text, 40, interval '1 hour');
  if not (v_student_minute and v_student_hour) then return false; end if;

  -- 2. A named listing must belong to this student and accept photos. A
  --    foreign or unusable listing id never reaches the shared windows.
  if p_listing is not null and not exists (
    select 1 from public.listings l
     where l.id = p_listing
       and l.owner_id = p_student
       and l.kind in ('housing'::public.listing_kind, 'marketplace'::public.listing_kind)
       and l.status = 'active'::public.listing_status
  ) then
    return false;
  end if;

  -- 3. Only admitted, owner-verified requests consume shared capacity.
  if not private.bump_listing_photo_attempt('global_minute', 'all', 60, interval '1 minute') then
    return false;
  end if;
  if p_listing is not null then
    return private.bump_listing_photo_attempt('listing_hour', p_listing::text, 20, interval '1 hour');
  end if;
  return true;
end;
$function$;

create or replace function private.is_eligible_listing_owner(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_gisma_student_account(p_owner);
$$;

create or replace function public.set_profile_discovery(p_discoverable boolean)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); v_consent timestamptz;
begin
  if actor is null or p_discoverable is null then
    raise exception 'Sign in to change profile discovery' using errcode = '42501';
  end if;
  if p_discoverable and private.is_suspended(actor) then
    raise exception 'Suspended accounts cannot appear in the student directory' using errcode = '42501';
  end if;
  update public.profiles
     set is_discoverable = p_discoverable,
         discoverable_consented_at = case when p_discoverable then now() else null end
   where id = actor
   returning discoverable_consented_at into v_consent;
  if not found then
    raise exception 'Create your profile first' using errcode = '42501';
  end if;
  return v_consent;
end;
$$;

drop function if exists public.set_profile_discovery_audience(public.content_audience);
drop function if exists public.set_listing_audience(uuid, public.content_audience);
drop function if exists public.set_student_group_audience(uuid, public.content_audience);
drop function if exists private.guard_content_audience();
drop function if exists private.can_access_group(uuid);
drop function if exists private.require_audience_access();
drop function if exists private.current_user_can_see(public.content_audience);
drop function if exists private.current_user_is_member();
drop function if exists private.is_member(uuid);
drop function if exists private.is_member_account(uuid);
drop function if exists private.has_confirmed_email(uuid);

create or replace function public.student_activity_response(p_id uuid,p_action text,p_note text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_community_student();
  if p_action in ('join','apply','state') and not exists (
    select 1 from public.listings l where l.id=p_id and l.status='active'
    and not private.is_suspended(l.owner_id) and private.contact_allowed(l.owner_id)
  ) then raise exception 'Activity unavailable' using errcode='42501'; end if;
  return private.listing_participation_impl(p_id,p_action,p_note);
end $$;

-- Re-apply the GISMA-only directory rule (20261124100000 step 6): members who
-- opted in under open registration leave the student directory. No JWT here,
-- so the restored guards do not fire.
update public.profiles p
   set is_discoverable = false
 where p.is_discoverable
   and not private.has_gisma_student_email(p.id);

alter table public.listings drop column if exists audience;
alter table public.student_groups drop column if exists audience;
alter table public.profiles drop column if exists discovery_audience;

commit;
