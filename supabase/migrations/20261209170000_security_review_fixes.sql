-- GISMATE security review fixes (independent adversarial review, 9 Dec 2026).
-- DRAFT FOR STAGING REVIEW. Requires 20261209100000 .. 20261209160000.
--
-- F-01 High   Forged reports: members inserted reports directly, pairing any
--             listing with any reported_user_id, so a moderator's "Suspend"
--             hit an innocent account. Direct INSERT is revoked (report_content
--             is the only path), a trigger ties reported_user_id to the target's
--             owner, and earlier-report counts use distinct reporters.
-- F-02 Med    Direct job_applications INSERT/DELETE let suspended accounts
--             apply and let withdrawn applications be resubmitted. Revoked;
--             suspension guard added to applications and participation.
-- F-03 Med    One mailbox backed several verified accounts (plus-addressing,
--             affiliation reused as another account's login). Canonical
--             mailbox comparison everywhere and a canonical unique index.
-- F-04 Med    Sanctions did not survive account deletion. Address-level
--             private.blocked_mailboxes, independent of accounts, filled by
--             admin revocations and suspensions; checked at verification,
--             at login-based verification and at profile creation.
-- F-05 Med    Code guessing at scale. 8-digit codes, platform-wide (150/day)
--             and per-domain (100/day) challenge caps, 20 code entries per
--             account per 30 days.
-- F-07 Low    Suspended moderators kept their powers and could lift their own
--             suspension; moderators could suspend administrators. Fixed.
-- F-08 Low    Reports vanished when the reporter deleted their account.
--             reporter_id is now ON DELETE SET NULL.
-- F-09 Low    Data export gaps (applications, participation, activity details,
--             verification attempts, publisher requests, group files).
-- F-12 Low    The legacy login rule now honours blocked and held mailboxes.
-- F-14 Info   Reports are limited to listings the reporter can see.
-- F-15 Info   UPDATE on saved_listings revoked (the app only inserts/deletes).
-- F-06 (timing) is fixed in the Edge Function; F-10, F-11, F-13, F-16..F-19
-- are tracked in docs/GISMATE_SECURITY_REVIEW.md.
begin;

-- Canonical mailbox: lower case, trimmed, "+tag" removed from the local part.
create function private.canonical_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select case when position('@' in e) > 1
              then regexp_replace(split_part(e, '@', 1), '[+].*$', '') || '@' || split_part(e, '@', 2)
              else e end
    from (select lower(btrim(coalesce(p_email, ''))) e) x;
$$;
create function private.mailbox_hash(p_email text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(private.canonical_email(p_email), 'UTF8')), 'hex');
$$;
revoke all on function private.canonical_email(text), private.mailbox_hash(text) from public, anon, authenticated;

-- Address-level blocks that outlive accounts (no foreign keys on purpose).
create table private.blocked_mailboxes (
  mailbox_sha256 text primary key check (mailbox_sha256 ~ '^[0-9a-f]{64}$'),
  reason text not null check (reason in ('admin_revoked', 'suspension')),
  source_user uuid,
  created_at timestamptz not null default now()
);
create index blocked_mailboxes_source_idx on private.blocked_mailboxes (source_user) where source_user is not null;
alter table private.blocked_mailboxes enable row level security;
revoke all on private.blocked_mailboxes from public, anon, authenticated;

create or replace function private.is_moderator(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (select 1 from public.moderators m where m.user_id = p_user)
     and not private.is_suspended(p_user);
$$;

create or replace function private.has_gisma_student_email(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (
    select 1 from auth.users u
    where u.id = p_user
      and (to_jsonb(u) ->> 'email_confirmed_at') is not null
      and lower(btrim(to_jsonb(u) ->> 'email')) ~ '^[^@+[:space:]]+@gisma-student[.]com$'
      and not exists (select 1 from public.student_affiliations a
                       where a.user_id <> p_user and a.revoked_at is null
                         and private.canonical_email(a.email) = private.canonical_email(to_jsonb(u) ->> 'email'))
      and not exists (select 1 from private.blocked_mailboxes b
                       where b.mailbox_sha256 = private.mailbox_hash(to_jsonb(u) ->> 'email'))
  );
$$;

create or replace function private.remember_suspended_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_hash text := private.email_fingerprint(new.user_id);
begin
  if v_hash is not null then
    insert into private.suspended_identities (email_sha256) values (v_hash) on conflict do nothing;
  end if;
  -- Plus-address and case variants of the login, and every university address
  -- the account verified, stay blocked even if the account is deleted.
  insert into private.blocked_mailboxes (mailbox_sha256, reason, source_user)
  select private.mailbox_hash(e), 'suspension', new.user_id from (
    select to_jsonb(u) ->> 'email' e from auth.users u where u.id = new.user_id
    union select a.email from public.student_affiliations a where a.user_id = new.user_id) x
  where e is not null on conflict (mailbox_sha256) do nothing;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION private.reject_suspended_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from private.suspended_identities s where s.email_sha256 = private.email_fingerprint(new.id))
     or exists (select 1 from private.blocked_mailboxes b join auth.users u on u.id = new.id
                 where b.reason = 'suspension' and b.mailbox_sha256 = private.mailbox_hash(to_jsonb(u) ->> 'email')) then
    raise exception 'This email address is suspended from GISMATE' using errcode = '42501';
  end if;
  return new;
end;
$function$;

create or replace function public.begin_institution_email_challenge(
  p_user uuid, p_email text, p_code_salt text, p_code_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_email text := private.normalise_email(p_email);
  v_match record;
  v_recent integer;
  v_deliver boolean := true;
begin
  if p_user is null or not exists (
       select 1 from auth.users u join public.profiles p on p.id = u.id
        where u.id = p_user and u.email_confirmed_at is not null
          and not coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false)) then
    return jsonb_build_object('status', 'profile_required');
  end if;
  if private.is_suspended(p_user) then return jsonb_build_object('status', 'suspended'); end if;
  if not private.is_valid_email(v_email) then return jsonb_build_object('status', 'invalid_email'); end if;
  if p_code_salt is null or char_length(p_code_salt) not between 16 and 128
     or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid challenge material' using errcode = '22023';
  end if;
  -- Serialise per account and per address so parallel requests cannot
  -- overrun the limits below (check-then-insert).
  perform pg_advisory_xact_lock(hashtextextended('gismate-verify-user:' || p_user::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('gismate-verify-addr:' || v_email, 0));
  -- Data minimisation: attempts older than 30 days are not kept.
  delete from private.institution_email_challenges where created_at < now() - interval '30 days';
  select * into v_match from private.match_institution_domain(v_email);
  if not found then return jsonb_build_object('status', 'unsupported_domain'); end if;
  if v_match.policy = 'staff' then return jsonb_build_object('status', 'not_student_domain'); end if;
  -- Limits run BEFORE any check that depends on who holds the address, so the
  -- answer cannot be used to probe addresses once the quota is used up.
  -- Per account: 3 per 15 minutes, 10 per day, 3 distinct addresses per day.
  -- Per (account, address): 3 per day. Per address across accounts: 10 per day.
  select count(*) into v_recent from private.institution_email_challenges c
   where c.user_id = p_user and c.created_at > now() - interval '15 minutes';
  if v_recent >= 3 then return jsonb_build_object('status', 'rate_limited'); end if;
  select count(*) into v_recent from private.institution_email_challenges c
   where c.user_id = p_user and c.created_at > now() - interval '1 day';
  if v_recent >= 10 then return jsonb_build_object('status', 'rate_limited'); end if;
  select count(distinct lower(c.email)) into v_recent from private.institution_email_challenges c
   where c.user_id = p_user and c.created_at > now() - interval '1 day' and lower(c.email) <> v_email;
  if v_recent >= 3 then return jsonb_build_object('status', 'rate_limited'); end if;
  select count(*) into v_recent from private.institution_email_challenges c
   where c.user_id = p_user and lower(c.email) = v_email and c.created_at > now() - interval '1 day';
  if v_recent >= 3 then return jsonb_build_object('status', 'rate_limited'); end if;
  select count(*) into v_recent from private.institution_email_challenges c
   where lower(c.email) = v_email and c.created_at > now() - interval '1 day';
  if v_recent >= 10 then return jsonb_build_object('status', 'rate_limited'); end if;
  -- Platform-wide and per-domain daily caps bound guessing by farmed accounts
  -- and protect the shared email budget (security review F-05).
  select count(*) into v_recent from private.institution_email_challenges c where c.created_at > now() - interval '1 day';
  if v_recent >= 150 then return jsonb_build_object('status', 'rate_limited'); end if;
  select count(*) into v_recent from private.institution_email_challenges c
   where c.domain = v_match.domain and c.created_at > now() - interval '1 day';
  if v_recent >= 100 then return jsonb_build_object('status', 'rate_limited'); end if;
  -- At most 20 code entries per account in 30 days, whatever the number of codes.
  select coalesce(sum(c.attempts), 0) into v_recent from private.institution_email_challenges c where c.user_id = p_user;
  if v_recent >= 20 then return jsonb_build_object('status', 'rate_limited'); end if;
  -- An expired affiliation no longer holds the address.
  update public.student_affiliations set revoked_at = now(), revoked_reason = 'Expired'
   where private.canonical_email(email) = private.canonical_email(v_email) and revoked_at is null and expires_at <= now();
  -- Unavailable addresses: verified by another account, revoked by an
  -- administrator, or another account's login address. The caller gets the
  -- same 'sent' answer and nothing is emailed, so this cannot be probed.
  if exists (select 1 from public.student_affiliations a
              where private.canonical_email(a.email) = private.canonical_email(v_email)
                and ((a.revoked_at is null and a.user_id <> p_user) or a.revoked_by_admin))
     or exists (select 1 from auth.users u
                 where u.id <> p_user and u.email_confirmed_at is not null
                   and private.canonical_email(u.email) = private.canonical_email(v_email))
     or exists (select 1 from private.blocked_mailboxes b where b.mailbox_sha256 = private.mailbox_hash(v_email)) then
    v_deliver := false;
  end if;
  -- Only the newest code is usable. An undeliverable challenge still counts
  -- against the limits, and its hash matches no code.
  update private.institution_email_challenges set consumed_at = now()
   where user_id = p_user and consumed_at is null;
  insert into private.institution_email_challenges
    (user_id, email, domain, institution_id, policy, code_salt, code_hash, expires_at, deliverable)
  values (p_user, v_email, v_match.domain, v_match.institution_id, v_match.policy,
          p_code_salt, case when v_deliver then p_code_hash else encode(sha256(gen_random_uuid()::text::bytea), 'hex') end,
          now() + interval '15 minutes', v_deliver);
  return jsonb_build_object('status', 'sent', 'email', v_email, 'deliver', v_deliver,
    'institution', (select i.name from public.institutions i where i.id = v_match.institution_id),
    'grants_student', v_match.policy = 'students');
end $$;

create or replace function public.confirm_institution_email(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  c private.institution_email_challenges;
  v_grants boolean;
  v_affiliation uuid;
begin
  if actor is null then raise exception 'Sign in to verify a university email' using errcode = '42501'; end if;
  if private.is_suspended(actor) then raise exception 'Suspended accounts cannot verify' using errcode = '42501'; end if;
  select * into c from private.institution_email_challenges
   where user_id = actor and consumed_at is null and expires_at > now()
   order by created_at desc limit 1 for update;
  if not found then return jsonb_build_object('status', 'expired'); end if;
  if c.attempts >= 5 then return jsonb_build_object('status', 'too_many_attempts'); end if;
  if (select coalesce(sum(x.attempts), 0) from private.institution_email_challenges x where x.user_id = actor) >= 20 then
    return jsonb_build_object('status', 'too_many_attempts');
  end if;
  -- Count the attempt before comparing; returning (not raising) keeps it.
  update private.institution_email_challenges set attempts = attempts + 1 where id = c.id;
  if coalesce(btrim(p_code), '') !~ '^[0-9]{8}$'
     or encode(sha256(convert_to(c.code_salt || ':' || btrim(p_code), 'UTF8')), 'hex') <> c.code_hash then
    return jsonb_build_object('status', 'incorrect', 'attempts_left', greatest(0, 4 - c.attempts));
  end if;
  -- The domain may have been deactivated or reclassified since the code was sent.
  if not exists (select 1 from public.institution_email_domains d
                  where d.domain = c.domain and d.active and d.policy = c.policy) then
    update private.institution_email_challenges set consumed_at = now() where id = c.id;
    return jsonb_build_object('status', 'unsupported_domain');
  end if;
  if exists (select 1 from public.student_affiliations a
              where private.canonical_email(a.email) = private.canonical_email(c.email)
                and ((a.revoked_at is null and a.user_id <> actor) or a.revoked_by_admin))
     or exists (select 1 from auth.users u
                 where u.id <> actor and u.email_confirmed_at is not null
                   and private.canonical_email(u.email) = private.canonical_email(c.email))
     or exists (select 1 from private.blocked_mailboxes b where b.mailbox_sha256 = private.mailbox_hash(c.email)) then
    update private.institution_email_challenges set consumed_at = now() where id = c.id;
    return jsonb_build_object('status', 'address_unavailable');
  end if;
  update private.institution_email_challenges set consumed_at = now() where id = c.id;
  v_grants := c.policy = 'students';
  update public.student_affiliations set revoked_at = now(), revoked_reason = 'Replaced by a newer verification'
   where user_id = actor and revoked_at is null
     and (institution_id = c.institution_id or private.canonical_email(email) = private.canonical_email(c.email));
  insert into public.student_affiliations (user_id, institution_id, email, domain, grants_student, expires_at)
  values (actor, c.institution_id, c.email, c.domain, v_grants, now() + interval '1 year')
  returning id into v_affiliation;
  perform private.sync_student_status(actor);
  return jsonb_build_object('status', 'verified', 'affiliation_id', v_affiliation,
    'verified_student', private.is_verified_student(actor),
    'needs_manual_review', not v_grants);
end $$;

create or replace function public.admin_revoke_student_affiliation(p_affiliation uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  if not private.is_platform_admin((select auth.uid())) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 5 and 200 then
    raise exception 'A reason of 5 to 200 characters is required' using errcode = '22023';
  end if;
  update public.student_affiliations set revoked_at = now(), revoked_reason = btrim(p_reason), revoked_by_admin = true
   where id = p_affiliation and revoked_at is null returning user_id into v_user;
  if not found then raise exception 'Affiliation unavailable' using errcode = '22023'; end if;
  insert into private.blocked_mailboxes (mailbox_sha256, reason, source_user)
  select private.mailbox_hash(a.email), 'admin_revoked', null from public.student_affiliations a where a.id = p_affiliation
  on conflict (mailbox_sha256) do update set reason = 'admin_revoked', source_user = null;
  perform private.sync_student_status(v_user);
end $$;

CREATE OR REPLACE FUNCTION public.lift_suspension(p_user uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  values (p_user, 'suspension_lifted', left('Your GISMATE account suspension was lifted. ' || v_reason, 1500));
end;
$function$;

CREATE OR REPLACE FUNCTION public.moderate_report(p_report uuid, p_action text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    insert into public.account_suspensions (user_id, reason, suspended_by)
      values (r.reported_user_id, v_reason, actor)
      on conflict (user_id) do nothing;
    update public.listings set status = 'closed'::public.listing_status
     where owner_id = r.reported_user_id and status <> 'closed'::public.listing_status;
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
$function$;

create or replace function public.moderation_queue(p_status text default 'open', p_limit integer default 50)
returns table (
  id uuid, created_at timestamptz, reason public.report_reason, details text, status text,
  target_kind text, listing_id uuid, group_message_id uuid, message_id uuid,
  reported_user_id uuid, content_snapshot text, prior_reports bigint,
  decision text, decision_reason text, decided_at timestamptz
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_moderator((select auth.uid())) then
    raise exception 'Moderator access required' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('open', 'actioned', 'dismissed') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  return query
    select r.id, r.created_at, r.reason, r.details, r.status,
           case when r.listing_id is not null then 'listing'
                when r.group_message_id is not null then 'group_message'
                when r.message_id is not null then 'message'
                else 'user' end,
           r.listing_id, r.group_message_id, r.message_id, r.reported_user_id,
           r.content_snapshot,
           (select count(distinct x.reporter_id) from public.reports x
             where x.reported_user_id = r.reported_user_id and x.id <> r.id
               and x.reporter_id is distinct from r.reporter_id),
           r.decision, r.decision_reason, r.decided_at
      from public.reports r
     where r.status = p_status
     order by case when p_status = 'open' then r.created_at end asc,
              r.decided_at desc nulls last
     limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

create or replace function public.report_content(
  p_target_kind text, p_target_id uuid, p_reason public.report_reason, p_details text default ''
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  v_reported uuid; v_listing uuid; v_group_message uuid; v_message uuid;
  v_snapshot text; v_id uuid;
begin
  if actor is null or not exists (select 1 from public.profiles p where p.id = actor) then
    raise exception 'Complete your profile before reporting' using errcode = '42501';
  end if;
  if p_target_id is null or p_reason is null or p_details is null or char_length(p_details) > 2000 then
    raise exception 'Invalid report' using errcode = '22023';
  end if;
  if p_target_kind = 'listing' then
    select l.owner_id, l.id, left(l.title || E'\n' || l.description, 4000)
      into v_reported, v_listing, v_snapshot
      from public.listings l
     where l.id = p_target_id and l.status = 'active'::public.listing_status
       and (l.owner_id = actor or (l.review_status in ('not_required', 'approved')
            and (l.audience = 'members' or private.is_verified_student(actor))));
  elsif p_target_kind = 'group_message' then
    select m.author_id, m.id, left(m.body, 4000)
      into v_reported, v_group_message, v_snapshot
      from public.student_group_messages m
     where m.id = p_target_id
       and exists (select 1 from public.student_group_members gm
                    where gm.group_id = m.group_id and gm.user_id = actor);
  elsif p_target_kind = 'message' then
    select m.sender_id, m.id, left(m.body, 4000)
      into v_reported, v_message, v_snapshot
      from public.messages m
     where m.id = p_target_id
       and exists (select 1 from public.conversation_members cm
                    where cm.conversation_id = m.conversation_id and cm.user_id = actor);
  elsif p_target_kind = 'user' then
    select p.id, left(p.display_name || E'\n' || p.bio, 4000)
      into v_reported, v_snapshot
      from public.profiles p where p.id = p_target_id;
  else
    raise exception 'Unsupported report target' using errcode = '22023';
  end if;
  if v_reported is null then
    raise exception 'That content is not available to report' using errcode = '22023';
  end if;
  if v_reported = actor then
    raise exception 'You cannot report yourself' using errcode = '22023';
  end if;
  insert into public.reports (reporter_id, listing_id, reported_user_id, group_message_id,
                              message_id, reason, details, content_snapshot)
  values (actor, v_listing, v_reported, v_group_message, v_message, p_reason,
          btrim(p_details), coalesce(v_snapshot, ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.export_my_data()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); v_email text;
begin
  if actor is null then
    raise exception 'Sign in to export your data' using errcode = '42501';
  end if;
  -- FK-free window: works before a profile exists (reviewer finding: consume_action
  -- references profiles and failed with 23503 for profile-less accounts).
  if not private.bump_service_window('export_student_day', actor::text, 5, interval '1 day') then
    raise exception 'You can download your data up to 5 times a day' using errcode = 'P0001';
  end if;
  -- to_jsonb keeps this portable to schemas where auth.users lacks columns.
  select to_jsonb(u) ->> 'email' into v_email from auth.users u where u.id = actor;
  return jsonb_build_object(
    'generated_at', now(),
    'account', jsonb_build_object('id', actor, 'email', v_email),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = actor),
    'listings', coalesce((select jsonb_agg(jsonb_build_object(
        'listing', to_jsonb(l),
        'housing_details', (select to_jsonb(h) from public.housing_details h where h.listing_id = l.id),
        'marketplace_details', (select to_jsonb(m) from public.marketplace_details m where m.listing_id = l.id),
        'photos', coalesce((select jsonb_agg(jsonb_build_object('object_path', lm.object_path, 'created_at', lm.created_at))
                              from public.listing_media lm where lm.listing_id = l.id), '[]'::jsonb))
        order by l.created_at)
      from public.listings l where l.owner_id = actor), '[]'::jsonb),
    'saved_listings', coalesce((select jsonb_agg(jsonb_build_object('listing_id', s.listing_id, 'created_at', s.created_at))
      from public.saved_listings s where s.user_id = actor), '[]'::jsonb),
    'conversations', coalesce((select jsonb_agg(jsonb_build_object(
        'conversation_id', c.id, 'title', c.title, 'listing_id', c.listing_id, 'joined_at', cm.joined_at))
      from public.conversation_members cm join public.conversations c on c.id = cm.conversation_id
      where cm.user_id = actor), '[]'::jsonb),
    'messages_sent', coalesce((select jsonb_agg(jsonb_build_object(
        'conversation_id', m.conversation_id, 'body', m.body, 'created_at', m.created_at) order by m.created_at)
      from public.messages m where m.sender_id = actor), '[]'::jsonb),
    'group_memberships', coalesce((select jsonb_agg(jsonb_build_object(
        'group_id', g.id, 'name', g.name, 'owner', g.owner_id = actor, 'joined_at', gm.joined_at))
      from public.student_group_members gm join public.student_groups g on g.id = gm.group_id
      where gm.user_id = actor), '[]'::jsonb),
    'group_posts', coalesce((select jsonb_agg(jsonb_build_object(
        'group_id', gp.group_id, 'body', gp.body, 'created_at', gp.created_at) order by gp.created_at)
      from public.student_group_messages gp where gp.author_id = actor), '[]'::jsonb),
    'reports_filed', coalesce((select jsonb_agg(jsonb_build_object(
        'reason', r.reason, 'details', r.details, 'status', r.status, 'created_at', r.created_at))
      from public.reports r where r.reporter_id = actor), '[]'::jsonb),
    'blocked_users', coalesce((select jsonb_agg(jsonb_build_object('blocked_id', b.blocked_id, 'created_at', b.created_at))
      from public.user_blocks b where b.blocker_id = actor), '[]'::jsonb),
    'moderation_notices', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', n.kind, 'message', n.message, 'created_at', n.created_at))
      from public.moderation_notices n where n.user_id = actor), '[]'::jsonb),
    'suspension', (select jsonb_build_object('reason', s.reason, 'suspended_at', s.suspended_at)
      from public.account_suspensions s where s.user_id = actor),
    -- Open registration (20261209100000): verified university addresses,
    -- including withdrawn or expired ones, and university requests.
    'student_affiliations', coalesce((select jsonb_agg(jsonb_build_object(
        'institution', i.name, 'email', a.email, 'grants_student', a.grants_student, 'verified_at', a.verified_at,
        'expires_at', a.expires_at, 'revoked_at', a.revoked_at, 'revoked_reason', a.revoked_reason) order by a.verified_at)
      from public.student_affiliations a join public.institutions i on i.id = a.institution_id
      where a.user_id = actor), '[]'::jsonb),
    'institution_requests', coalesce((select jsonb_agg(jsonb_build_object(
        'institution_name', r.institution_name, 'email_domain', r.email_domain, 'country_code', r.country_code,
        'website', r.website, 'status', r.status, 'review_note', r.review_note, 'created_at', r.created_at) order by r.created_at)
      from public.institution_requests r where r.requester_id = actor), '[]'::jsonb),
    'listing_audiences', coalesce((select jsonb_agg(jsonb_build_object('listing_id', l.id, 'audience', l.audience))
      from public.listings l where l.owner_id = actor), '[]'::jsonb),
    'directory_audience', (select p.discovery_audience from public.profiles p where p.id = actor),
    -- Security review F-09: applications, participation, activity details,
    -- addresses entered for verification, publisher requests, group files.
    'job_applications', coalesce((select jsonb_agg(jsonb_build_object('job_listing_id', j.job_listing_id, 'cover_note', j.cover_note,
        'status', j.status, 'withdrawn_at', j.withdrawn_at, 'created_at', j.created_at) order by j.created_at)
      from public.job_applications j where j.applicant_id = actor), '[]'::jsonb),
    'trip_participation', coalesce((select jsonb_agg(jsonb_build_object('trip_listing_id', t.trip_listing_id, 'joined_at', t.joined_at))
      from public.trip_participants t where t.user_id = actor), '[]'::jsonb),
    'event_participation', coalesce((select jsonb_agg(jsonb_build_object('event_listing_id', e.event_listing_id, 'joined_at', e.joined_at))
      from public.event_participants e where e.user_id = actor), '[]'::jsonb),
    'activity_details', coalesce((select jsonb_agg(jsonb_build_object('listing_id', l.id,
        'job', (select to_jsonb(d) from public.job_details d where d.listing_id = l.id),
        'trip', (select to_jsonb(d) from public.trip_details d where d.listing_id = l.id),
        'event', (select to_jsonb(d) from public.event_details d where d.listing_id = l.id)))
      from public.listings l where l.owner_id = actor and l.kind in ('job', 'trip', 'event')), '[]'::jsonb),
    'verification_attempts', coalesce((select jsonb_agg(jsonb_build_object('email', c.email, 'created_at', c.created_at,
        'attempts', c.attempts, 'consumed_at', c.consumed_at) order by c.created_at)
      from private.institution_email_challenges c where c.user_id = actor), '[]'::jsonb),
    'publisher_requests', coalesce((select jsonb_agg(to_jsonb(r) - 'user_id') from public.publisher_requests r where r.user_id = actor), '[]'::jsonb),
    'group_files', coalesce((select jsonb_agg(jsonb_build_object('group_id', f.group_id, 'original_name', f.original_name,
        'media_type', f.media_type, 'size_bytes', f.size_bytes, 'status', f.status, 'created_at', f.created_at))
      from public.student_group_files f where f.uploader_id = actor), '[]'::jsonb)
  );
end;
$$;

-- F-01: reports only through report_content, and always about the target's author.
revoke insert on public.reports from authenticated;
revoke insert (reporter_id, listing_id, reported_user_id, reason, details) on public.reports from authenticated;
drop policy if exists "reports_insert_self" on public.reports;
create function private.check_report_target() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  if new.listing_id is not null then
    select l.owner_id into v_owner from public.listings l where l.id = new.listing_id;
  elsif new.message_id is not null then
    select m.sender_id into v_owner from public.messages m where m.id = new.message_id;
  elsif new.group_message_id is not null then
    select g.author_id into v_owner from public.student_group_messages g where g.id = new.group_message_id;
  else
    return new; -- a report about a person names that person directly
  end if;
  if v_owner is distinct from new.reported_user_id then
    raise exception 'A report must name the author of the reported content' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function private.check_report_target() from public, anon, authenticated;
create trigger a_report_target before insert on public.reports
  for each row execute function private.check_report_target();

-- F-08: a report outlives its reporter's account.
alter table public.reports alter column reporter_id drop not null;
alter table public.reports drop constraint reports_reporter_id_fkey;
alter table public.reports add constraint reports_reporter_id_fkey
  foreign key (reporter_id) references public.profiles(id) on delete set null;

-- F-02: applications only through student_activity_response; suspended accounts cannot apply or join.
revoke insert, delete on public.job_applications from authenticated;
revoke insert (applicant_id, job_listing_id, cover_note) on public.job_applications from authenticated;
create trigger a_suspension_guard before insert on public.job_applications
  for each row execute function private.reject_suspended_actor();
create trigger a_suspension_guard before insert on public.trip_participants
  for each row execute function private.reject_suspended_actor();
create trigger a_suspension_guard before insert on public.event_participants
  for each row execute function private.reject_suspended_actor();

-- F-15: saved items are only inserted (ignoring duplicates) and deleted.
revoke update on public.saved_listings from authenticated;
revoke update (listing_id, user_id, created_at) on public.saved_listings from authenticated;

-- F-03: one mailbox backs one account, whatever its case or +tag.
create unique index student_affiliations_one_account_per_mailbox
  on public.student_affiliations (private.canonical_email(email)) where revoked_at is null;

-- F-04: carry existing sanctions into the address-level blocks.
insert into private.blocked_mailboxes (mailbox_sha256, reason, source_user)
select private.mailbox_hash(a.email), 'admin_revoked', null from public.student_affiliations a where a.revoked_by_admin
on conflict (mailbox_sha256) do nothing;
insert into private.blocked_mailboxes (mailbox_sha256, reason, source_user)
select private.mailbox_hash(to_jsonb(u) ->> 'email'), 'suspension', s.user_id
  from public.account_suspensions s join auth.users u on u.id = s.user_id
 where (to_jsonb(u) ->> 'email') is not null
on conflict (mailbox_sha256) do nothing;

commit;
