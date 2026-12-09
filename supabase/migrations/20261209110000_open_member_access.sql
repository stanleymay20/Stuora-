-- Gismate open registration, part 2: confirmed members use the core product.
-- DRAFT FOR STAGING REVIEW. Do not apply to production (mljmifovcthvtuquvyzf)
-- without the owner's separate go decision. Requires 20261209100000.
--
-- Owner decisions (9 Dec 2026): anyone with a confirmed email may register.
-- A confirmed member may use Housing, Marketplace, messaging, Events, Trips,
-- Jobs, the directory (opt-in), the assistant and general groups. Verified
-- students (see part 1) additionally get what is genuinely student-exclusive:
-- partner student offers and redemptions, and any listing, opportunity or
-- group whose author limited it to verified students (audience below).
--
-- Consent: listings, groups and directory profiles that exist today were
-- shared with GISMA students only. They keep that audience
-- ('verified_students'). Only content created after this migration defaults
-- to all members, and an author may widen or narrow their own content.
--
-- This migration re-points the GISMA rule from 20261124100000/120000/130000
-- and 20261127090000 to member / verified-student rules. Every existing guard,
-- restrictive read policy, suspension, rate limit, review and block remains;
-- only the eligibility predicate changes.
begin;

-- 1. Audience ---------------------------------------------------------------
-- Existing rows take the first default; new rows the second.
alter table public.listings add column audience public.content_audience not null default 'verified_students';
alter table public.listings alter column audience set default 'members';
alter table public.student_groups add column audience public.content_audience not null default 'verified_students';
alter table public.student_groups alter column audience set default 'members';
alter table public.profiles add column discovery_audience public.content_audience not null default 'verified_students';
alter table public.profiles alter column discovery_audience set default 'members';

-- 2. Member rules -----------------------------------------------------------
create function private.has_confirmed_email(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (
    select 1 from auth.users u
     where u.id = p_user
       and (to_jsonb(u) ->> 'email_confirmed_at') is not null
       and nullif(btrim(coalesce(to_jsonb(u) ->> 'email', '')), '') is not null
       and not coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false));
$$;

create function private.is_member_account(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_confirmed_email(p_user)
     and exists (select 1 from public.profiles p where p.id = p_user);
$$;

create function private.is_member(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member_account(p_user) and not private.is_suspended(p_user);
$$;

create function private.current_user_is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member_account((select auth.uid()));
$$;

-- Can the caller see content with this audience?
create function private.current_user_can_see(p_audience public.content_audience) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_audience
    when 'members' then private.current_user_is_member()
    else private.current_user_is_verified_student() end;
$$;

revoke all on function private.has_confirmed_email(uuid), private.is_member_account(uuid),
  private.is_member(uuid) from public, anon, authenticated;
revoke all on function private.current_user_is_member(), private.current_user_can_see(public.content_audience) from public, anon;
grant execute on function private.current_user_is_member(), private.current_user_can_see(public.content_audience) to authenticated;

-- 3. Shared write guard (same triggers, new predicate) ------------------------
create or replace function private.reject_non_student_actor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  -- Student-exclusive by nature. Everything else that is exclusive is so by
  -- its audience (guard_content_audience / require_audience_access).
  student_only boolean := tg_table_name = 'benefit_redemptions';
begin
  if actor is null then return new; end if;

  if tg_table_name = 'profiles' then
    -- Any confirmed email may create and edit a profile; a profile may always be hidden.
    if private.has_confirmed_email(actor) or (tg_op = 'UPDATE' and new.is_discoverable is false) then
      return new;
    end if;
    raise exception 'Confirm your email address first' using errcode = '42501';
  end if;

  if student_only then
    if private.is_verified_student(actor) then return new; end if;
  elsif private.is_member_account(actor) then
    return new;
  end if;

  if tg_table_name = 'listings' and tg_op = 'UPDATE' then
    -- Staff moderators act on other people's listings through SECURITY DEFINER functions.
    if old.owner_id <> actor and private.is_moderator(actor) then
      return new;
    end if;
    -- An owner who lost eligibility may archive a published listing and change nothing else.
    if old.status in ('active'::public.listing_status, 'reserved'::public.listing_status)
       and new.status = 'closed'::public.listing_status then
      if (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at') then
        return new;
      end if;
    end if;
  end if;

  if student_only then
    raise exception 'Student offers are for verified students. Verify your university email in your profile.'
      using errcode = '42501';
  end if;
  raise exception 'A confirmed GISMATE account is required' using errcode = '42501';
end $$;

-- An author may only choose the verified-students audience if they are one.
create function private.guard_content_audience() returns trigger
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); v_new public.content_audience; v_old public.content_audience;
begin
  if actor is null then return new; end if;
  if tg_table_name = 'profiles' then
    v_new := new.discovery_audience;
    if tg_op = 'UPDATE' then v_old := old.discovery_audience; end if;
  else
    v_new := new.audience;
    if tg_op = 'UPDATE' then v_old := old.audience; end if;
  end if;
  if v_new = 'verified_students' and v_new is distinct from v_old
     and not private.is_verified_student(actor) and not private.is_moderator(actor) then
    raise exception 'Only verified students can limit content to verified students' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guard_content_audience() from public, anon, authenticated;
create trigger a_audience_guard before insert or update on public.listings
  for each row execute function private.guard_content_audience();
create trigger a_audience_guard before insert or update on public.student_groups
  for each row execute function private.guard_content_audience();
create trigger a_audience_guard before insert or update on public.profiles
  for each row execute function private.guard_content_audience();

-- Joining, contacting, saving or responding needs access to the target's audience.
-- Trigger arguments: the column naming the target, and 'listing' or 'group'.
-- Covers RLS writes and SECURITY DEFINER RPCs alike, like require_published_activity.
create function private.require_audience_access() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  v_target uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
  v_audience public.content_audience;
  v_owner uuid;
begin
  if actor is null or v_target is null then return new; end if;
  if tg_argv[1] = 'group' then
    select g.audience, g.owner_id into v_audience, v_owner from public.student_groups g where g.id = v_target;
  else
    select l.audience, l.owner_id into v_audience, v_owner from public.listings l where l.id = v_target;
  end if;
  if v_audience = 'verified_students' and v_owner is distinct from actor
     and not private.is_verified_student(actor) then
    raise exception 'This is open to verified students only' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.require_audience_access() from public, anon, authenticated;
create trigger b_audience_access before insert on public.conversations
  for each row execute function private.require_audience_access('listing_id', 'listing');
create trigger b_audience_access before insert on public.saved_listings
  for each row execute function private.require_audience_access('listing_id', 'listing');
create trigger b_audience_access before insert on public.event_participants
  for each row execute function private.require_audience_access('event_listing_id', 'listing');
create trigger b_audience_access before insert on public.trip_participants
  for each row execute function private.require_audience_access('trip_listing_id', 'listing');
create trigger b_audience_access before insert on public.job_applications
  for each row execute function private.require_audience_access('job_listing_id', 'listing');
create trigger b_audience_access before insert on public.student_group_members
  for each row execute function private.require_audience_access('group_id', 'group');
-- Posting needs current access too (a narrowed group or a lapsed verification).
create trigger b_audience_access before insert on public.student_group_messages
  for each row execute function private.require_audience_access('group_id', 'group');

-- A group's audience is a read rule, not only a join rule: when an owner
-- narrows a group to verified students, or a member's verification lapses,
-- existing non-verified members lose access to its discussion and member list
-- (including Realtime, which applies the same RLS). They keep their own
-- membership row so they can leave.
create function private.can_access_group(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.student_groups g
     where g.id = p_group
       and (g.audience = 'members' or g.owner_id = (select auth.uid())
            or private.is_verified_student((select auth.uid()))));
$$;
revoke all on function private.can_access_group(uuid) from public, anon;
grant execute on function private.can_access_group(uuid) to authenticated;
create policy a_group_audience_read on public.student_group_messages as restrictive for select to authenticated
  using ((select private.can_access_group(group_id)));
create policy a_group_audience_read on public.student_group_members as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or (select private.can_access_group(group_id)));

-- 4. Reads ------------------------------------------------------------------
drop policy a_student_only_read on public.profiles;
drop policy a_student_only_read on public.messages;
drop policy a_student_only_read on public.student_group_messages;
drop policy a_student_only_read on public.student_group_members;
drop policy a_student_only_read on public.student_group_files;
drop policy a_student_only_read on public.job_applications;
drop policy a_student_only_read on public.trip_participants;
drop policy a_student_only_read on public.event_participants;

create policy a_member_only_read on public.profiles as restrictive for select to authenticated
  using (id = (select auth.uid()) or (select private.current_user_can_see(discovery_audience)));
create policy a_member_only_read on public.messages as restrictive for select to authenticated
  using (sender_id = (select auth.uid()) or (select private.current_user_is_member()));
create policy a_member_only_read on public.student_group_messages as restrictive for select to authenticated
  using (author_id = (select auth.uid()) or (select private.current_user_is_member()));
create policy a_member_only_read on public.student_group_members as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or (select private.current_user_is_member()));
create policy a_member_only_read on public.student_group_files as restrictive for select to authenticated
  using (uploader_id = (select auth.uid()) or (select private.current_user_is_member()));
create policy a_member_only_read on public.event_participants as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or (select private.current_user_is_member()));
create policy a_member_only_read on public.job_applications as restrictive for select to authenticated
  using (applicant_id = (select auth.uid()) or (select private.current_user_is_member()));
create policy a_member_only_read on public.trip_participants as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or (select private.current_user_is_member()));

-- Catalogue: listings published by members, within the reader's audience.
create or replace function private.is_eligible_listing_owner(p_owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member_account(p_owner);
$$;

drop policy listings_read_student_catalogue_or_owned on public.listings;
create policy listings_read_member_catalogue_or_owned on public.listings for select to authenticated
  using (owner_id = (select auth.uid())
         or ((select private.current_user_can_see(audience))
             and status = 'active'::public.listing_status
             and review_status in ('not_required', 'approved')
             and private.is_eligible_listing_owner(owner_id)));

drop policy student_groups_browse_students on public.student_groups;
create policy student_groups_browse_members on public.student_groups for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.current_user_can_see(audience)));

-- Student offers stay for verified students.
drop policy partner_offers_student_access on public.student_benefits;
create policy partner_offers_student_access on public.student_benefits as restrictive
  for select to authenticated using (offer_kind is null or (select private.current_user_is_verified_student()));

-- Private group files: members of the group with access to its audience.
create or replace function public.can_read_student_group_files(p_group uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
     and private.is_member_account((select auth.uid()))
     and exists (
       select 1 from public.student_group_members m
       join public.student_groups g on g.id = m.group_id
       where m.group_id = p_group and m.user_id = (select auth.uid())
         and (g.audience = 'members' or g.owner_id = (select auth.uid())
              or private.is_verified_student((select auth.uid())))
     )
     and not exists (
       select 1 from public.student_group_bans b
       where b.group_id = p_group and b.user_id = (select auth.uid())
     )
$$;

-- 5. Quotas, community actions, photo admission ---------------------------------
create or replace function private.is_quota_eligible(p_student uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(p_student);
$$;

create or replace function private.require_community_student() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_member((select auth.uid())) then
    raise exception 'A confirmed GISMATE account is required' using errcode = '42501';
  end if;
end $$;

create or replace function public.consume_listing_photo_attempt(p_student uuid, p_listing uuid default null::uuid)
returns boolean language plpgsql security definer set search_path = '' as $function$
declare
  v_student_minute boolean;
  v_student_hour boolean;
begin
  if p_student is null then return false; end if;
  -- 0. Only confirmed, unsuspended members may add listing photos.
  if not private.is_member(p_student) then return false; end if;

  v_student_minute := private.bump_listing_photo_attempt('student_minute', p_student::text, 10, interval '1 minute');
  v_student_hour := private.bump_listing_photo_attempt('student_hour', p_student::text, 40, interval '1 hour');
  if not (v_student_minute and v_student_hour) then return false; end if;

  if p_listing is not null and not exists (
    select 1 from public.listings l
     where l.id = p_listing
       and l.owner_id = p_student
       and l.kind in ('housing'::public.listing_kind, 'marketplace'::public.listing_kind)
       and l.status = 'active'::public.listing_status
  ) then
    return false;
  end if;

  if not private.bump_listing_photo_attempt('global_minute', 'all', 60, interval '1 minute') then
    return false;
  end if;
  if p_listing is not null then
    return private.bump_listing_photo_attempt('listing_hour', p_listing::text, 20, interval '1 hour');
  end if;
  return true;
end;
$function$;

-- Participation state (capacity, counts) and joins follow the catalogue:
-- reviewed, and within the caller's audience, unless the caller is the author.
create or replace function public.student_activity_response(p_id uuid,p_action text,p_note text default '') returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_community_student();
  if p_action in ('join','apply','state') and not exists (
    select 1 from public.listings l where l.id=p_id and l.status='active'
    and not private.is_suspended(l.owner_id) and private.contact_allowed(l.owner_id)
    and (l.owner_id = (select auth.uid())
         or (l.review_status in ('not_required','approved')
             and (l.audience = 'members' or private.is_verified_student((select auth.uid())))))
  ) then raise exception 'Activity unavailable' using errcode='42501'; end if;
  return private.listing_participation_impl(p_id,p_action,p_note);
end $$;

-- 6. Authors choose who sees their content ---------------------------------------
create or replace function public.set_profile_discovery(p_discoverable boolean)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); v_consent timestamptz;
begin
  if actor is null or p_discoverable is null then
    raise exception 'Sign in to change profile discovery' using errcode = '42501';
  end if;
  if p_discoverable and private.is_suspended(actor) then
    raise exception 'Suspended accounts cannot appear in the directory' using errcode = '42501';
  end if;
  -- Consent given now is for the audience the app now shows: all GISMATE members.
  update public.profiles
     set is_discoverable = p_discoverable,
         discoverable_consented_at = case when p_discoverable then now() else null end,
         discovery_audience = case when p_discoverable then 'members'::public.content_audience else discovery_audience end
   where id = actor
   returning discoverable_consented_at into v_consent;
  if not found then
    raise exception 'Create your profile first' using errcode = '42501';
  end if;
  return v_consent;
end;
$$;

create function public.set_profile_discovery_audience(p_audience public.content_audience) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if actor is null or p_audience is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.profiles set discovery_audience = p_audience where id = actor;
  if not found then raise exception 'Create your profile first' using errcode = '42501'; end if;
end $$;

create function public.set_listing_audience(p_listing uuid, p_audience public.content_audience) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if actor is null or p_audience is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.listings set audience = p_audience where id = p_listing and owner_id = actor;
  if not found then raise exception 'Listing unavailable' using errcode = '42501'; end if;
end $$;

create function public.set_student_group_audience(p_group uuid, p_audience public.content_audience) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if actor is null or p_audience is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.student_groups set audience = p_audience where id = p_group and owner_id = actor;
  if not found then raise exception 'Group unavailable' using errcode = '42501'; end if;
end $$;

revoke all on function public.set_profile_discovery_audience(public.content_audience),
  public.set_listing_audience(uuid, public.content_audience),
  public.set_student_group_audience(uuid, public.content_audience) from public, anon;
grant execute on function public.set_profile_discovery_audience(public.content_audience),
  public.set_listing_audience(uuid, public.content_audience),
  public.set_student_group_audience(uuid, public.content_audience) to authenticated;

-- 7. Signup: any well-formed address ------------------------------------------------
-- The hook keeps its name so the hosted hook URI and its grants stay valid.
-- Email confirmation, Auth rate limits and the guards above still apply.
create or replace function public.hook_require_gisma_signup(event jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
begin
  -- Self-contained: supabase_auth_admin has no access to the private schema.
  if char_length(v_email) <= 320
     and v_email ~ '^[^@[:space:]]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$' then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Use a valid email address.'));
end $$;

-- 8. Existing GISMA students: record the status the server already derives ----------
-- No JWT here, so the write guards do not fire. 'rejected' is left untouched.
update public.profiles p set student_status = 'verified'
 where p.student_status = 'unverified' and private.has_gisma_student_email(p.id);

commit;
