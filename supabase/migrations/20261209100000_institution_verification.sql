-- Gismate open registration, part 1: multi-university student verification.
-- DRAFT FOR STAGING REVIEW. Do not apply to production (mljmifovcthvtuquvyzf)
-- without the owner's separate go decision.
--
-- Anyone may register with any confirmed email (part 2). Being a *verified
-- student* is a separate, server-derived entitlement:
--
--   * Administrators keep a database of institutions and their email domains.
--     Each domain has a policy, because a university address does not by
--     itself prove student status:
--        students  - only students receive addresses here (gisma-student.com)
--        mixed     - staff and students share the domain: ownership is
--                    recorded, but student status needs a later manual review
--        staff     - never grants student status
--   * A signed-in member proves ownership of an institutional address with a
--     one-time code sent to that address (Edge Function institution-email,
--     which never stores the code: only a salted SHA-256 hash reaches SQL).
--     The institutional address is separate from the login address, so a
--     personal-email user verifies without a second account.
--   * Proven ownership of a `students` domain creates a student affiliation
--     that expires after one year. One institutional address can back only
--     one account.
--   * Members can ask for their university to be added.
--   * Existing GISMA students keep their status: a confirmed
--     @gisma-student.com login address remains sufficient on its own.
--   * Manual document verification is NOT implemented (GDPR and secure
--     document handling first). `mixed` domains wait for it.
--
-- account_kind stays 'student' for every individual account ("individual"),
-- so no enum change and no rewrite of existing function bodies is needed.
begin;

create type public.institution_domain_policy as enum ('students', 'mixed', 'staff');
create type public.content_audience as enum ('verified_students', 'members');

-- 1. Institutions and their email domains (administrator-managed) -------------
create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  -- Names appear in verification emails: printable text only, no links.
  name text not null check (char_length(btrim(name)) between 2 and 200
    and name !~ '[[:cntrl:]<>]' and name !~* '(://|www[.])'),
  country_code text check (country_code ~ '^[A-Z]{2}$'),
  website text check (website is null or (website ~ '^https://[^[:space:]]+$' and char_length(website) <= 300)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index institutions_name_country_key on public.institutions (lower(btrim(name)), coalesce(country_code, ''));

create table public.institution_email_domains (
  domain text primary key check (
    char_length(domain) <= 253
    and domain = lower(domain)
    and domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  policy public.institution_domain_policy not null,
  include_subdomains boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index institution_email_domains_institution_idx on public.institution_email_domains (institution_id);

alter table public.institutions enable row level security;
alter table public.institution_email_domains enable row level security;
revoke all on public.institutions, public.institution_email_domains from public, anon, authenticated;
-- Signed-in members may see which universities are supported (no personal data).
grant select on public.institutions, public.institution_email_domains to authenticated;
create policy institutions_read_members on public.institutions for select to authenticated using (true);
create policy institution_domains_read_active on public.institution_email_domains for select to authenticated using (active);

-- 2. Platform administrators (staff; granted with SQL only) -------------------
-- 'owner' is the accountable platform owner (also an administrator);
-- 'admin' manages institutions and requests. Moderation is separate
-- (public.moderators). Granted and revoked with SQL by the owner only.
create table private.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('owner', 'admin')),
  added_at timestamptz not null default now()
);
create unique index platform_admins_single_owner on private.platform_admins (role) where role = 'owner';
alter table private.platform_admins enable row level security;
revoke all on private.platform_admins from public, anon, authenticated;

create function private.is_platform_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (select 1 from private.platform_admins a where a.user_id = p_user);
$$;
revoke all on function private.is_platform_admin(uuid) from public, anon, authenticated;

-- 3. Requests to add a university ---------------------------------------------
create table public.institution_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  institution_name text not null check (char_length(btrim(institution_name)) between 2 and 200
    and institution_name !~ '[[:cntrl:]<>]' and institution_name !~* '(://|www[.])'),
  country_code text check (country_code ~ '^[A-Z]{2}$'),
  email_domain text not null check (
    char_length(email_domain) <= 253
    and email_domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'),
  website text check (website is null or (website ~ '^https://[^[:space:]]+$' and char_length(website) <= 300)),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text check (review_note is null or char_length(review_note) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index institution_requests_one_pending
  on public.institution_requests (requester_id, email_domain) where status = 'pending';
create index institution_requests_pending_idx on public.institution_requests (created_at) where status = 'pending';
create index institution_requests_reviewed_by_idx on public.institution_requests (reviewed_by);
alter table public.institution_requests enable row level security;
revoke all on public.institution_requests from public, anon, authenticated;
grant select on public.institution_requests to authenticated;
create policy institution_requests_read_own on public.institution_requests for select to authenticated
  using (requester_id = (select auth.uid()));

-- 4. Affiliations (verified institutional addresses) ---------------------------
create table public.student_affiliations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  email text not null check (char_length(email) <= 320),
  domain text not null,
  grants_student boolean not null,
  verified_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_reason text check (revoked_reason is null or char_length(revoked_reason) <= 200),
  -- Set by an administrator: the address cannot be verified again by anyone.
  revoked_by_admin boolean not null default false,
  check (expires_at > verified_at)
);
-- One institutional address backs one account at a time.
create unique index student_affiliations_one_account_per_address
  on public.student_affiliations (lower(email)) where revoked_at is null;
create unique index student_affiliations_one_per_institution
  on public.student_affiliations (user_id, institution_id) where revoked_at is null;
create index student_affiliations_institution_idx on public.student_affiliations (institution_id);
alter table public.student_affiliations enable row level security;
revoke all on public.student_affiliations from public, anon, authenticated;
grant select on public.student_affiliations to authenticated;
-- The institutional address is personal data: only its owner reads it.
create policy student_affiliations_read_own on public.student_affiliations for select to authenticated
  using (user_id = (select auth.uid()));

-- 5. One-time code challenges (server only) ------------------------------------
create table private.institution_email_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  domain text not null,
  institution_id uuid not null references public.institutions(id) on delete cascade,
  policy public.institution_domain_policy not null,
  code_salt text not null check (char_length(code_salt) between 16 and 128),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 0,
  -- false: the address is unavailable; nothing was emailed and no code matches.
  deliverable boolean not null default true,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index institution_email_challenges_user_idx on private.institution_email_challenges (user_id, created_at desc);
create index institution_email_challenges_email_idx on private.institution_email_challenges (lower(email), created_at desc);
create index institution_email_challenges_institution_idx on private.institution_email_challenges (institution_id);
alter table private.institution_email_challenges enable row level security;
revoke all on private.institution_email_challenges from public, anon, authenticated;

-- 6. Rules ---------------------------------------------------------------------
create function private.normalise_email(p_email text) returns text
language sql immutable set search_path = '' as $$
  select lower(btrim(coalesce(p_email, '')));
$$;

create function private.is_valid_email(p_email text) returns boolean
language sql immutable set search_path = '' as $$
  select char_length(private.normalise_email(p_email)) <= 320
     and private.normalise_email(p_email) ~ '^[^@[:space:]]+@[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$';
$$;

-- The most specific active domain entry covering an address, if any.
create function private.match_institution_domain(p_email text)
returns table (domain text, institution_id uuid, policy public.institution_domain_policy)
language sql stable security definer set search_path = '' as $$
  select d.domain, d.institution_id, d.policy
    from public.institution_email_domains d
   where d.active
     and private.is_valid_email(p_email)
     and (split_part(private.normalise_email(p_email), '@', 2) = d.domain
          or (d.include_subdomains and split_part(private.normalise_email(p_email), '@', 2) like '%.' || d.domain))
   order by char_length(d.domain) desc
   limit 1;
$$;
revoke all on function private.normalise_email(text), private.is_valid_email(text),
  private.match_institution_domain(text) from public, anon, authenticated;

-- Verified student: the legacy GISMA login address, or a current affiliation
-- with a students-policy domain; never for a profile marked rejected.
create function private.is_verified_student(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null
     and exists (select 1 from public.profiles p where p.id = p_user and p.student_status <> 'rejected')
     and (private.has_gisma_student_email(p_user)
          or exists (
            -- Re-match the address so a later, more specific domain entry
            -- (for example a staff subdomain) applies to existing affiliations.
            select 1 from public.student_affiliations a
             cross join lateral private.match_institution_domain(a.email) m
             where a.user_id = p_user and a.grants_student and a.revoked_at is null
               and a.expires_at > now() and m.policy = 'students'));
$$;
revoke all on function private.is_verified_student(uuid) from public, anon, authenticated;

create function private.current_user_is_verified_student() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_verified_student((select auth.uid()));
$$;
revoke all on function private.current_user_is_verified_student() from public, anon;
grant execute on function private.current_user_is_verified_student() to authenticated;

-- Server-owned student_status (clients hold no column grant for it).
-- 'rejected' is a moderator decision and sticks.
create function private.sync_student_status(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p
     set student_status = case when private.is_verified_student(p_user) then 'verified'::public.student_verification_status
                               else 'unverified'::public.student_verification_status end
   where p.id = p_user and p.student_status <> 'rejected'
     and p.student_status is distinct from (case when private.is_verified_student(p_user)
           then 'verified'::public.student_verification_status else 'unverified'::public.student_verification_status end);
end $$;
revoke all on function private.sync_student_status(uuid) from public, anon, authenticated;

-- 7. Code issue (Edge Function only) -------------------------------------------
-- Called with the service role after the Edge Function has validated the
-- caller's JWT. Returns a status for the function to act on; the plaintext
-- code never enters the database.
create function public.begin_institution_email_challenge(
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
  -- An expired affiliation no longer holds the address.
  update public.student_affiliations set revoked_at = now(), revoked_reason = 'Expired'
   where lower(email) = v_email and revoked_at is null and expires_at <= now();
  -- Unavailable addresses: verified by another account, revoked by an
  -- administrator, or another account's login address. The caller gets the
  -- same 'sent' answer and nothing is emailed, so this cannot be probed.
  if exists (select 1 from public.student_affiliations a
              where lower(a.email) = v_email
                and ((a.revoked_at is null and a.user_id <> p_user) or a.revoked_by_admin))
     or exists (select 1 from auth.users u
                 where u.id <> p_user and lower(btrim(u.email)) = v_email and u.email_confirmed_at is not null) then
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
revoke all on function public.begin_institution_email_challenge(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.begin_institution_email_challenge(uuid, text, text, text) to service_role;

-- 8. Code confirmation (any signed-in member) ----------------------------------
create function public.confirm_institution_email(p_code text)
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
  -- Count the attempt before comparing; returning (not raising) keeps it.
  update private.institution_email_challenges set attempts = attempts + 1 where id = c.id;
  if coalesce(btrim(p_code), '') !~ '^[0-9]{6}$'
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
              where lower(a.email) = c.email
                and ((a.revoked_at is null and a.user_id <> actor) or a.revoked_by_admin))
     or exists (select 1 from auth.users u
                 where u.id <> actor and lower(btrim(u.email)) = c.email and u.email_confirmed_at is not null) then
    update private.institution_email_challenges set consumed_at = now() where id = c.id;
    return jsonb_build_object('status', 'address_unavailable');
  end if;
  update private.institution_email_challenges set consumed_at = now() where id = c.id;
  v_grants := c.policy = 'students';
  update public.student_affiliations set revoked_at = now(), revoked_reason = 'Replaced by a newer verification'
   where user_id = actor and revoked_at is null
     and (institution_id = c.institution_id or lower(email) = c.email);
  insert into public.student_affiliations (user_id, institution_id, email, domain, grants_student, expires_at)
  values (actor, c.institution_id, c.email, c.domain, v_grants, now() + interval '1 year')
  returning id into v_affiliation;
  perform private.sync_student_status(actor);
  return jsonb_build_object('status', 'verified', 'affiliation_id', v_affiliation,
    'verified_student', private.is_verified_student(actor),
    'needs_manual_review', not v_grants);
end $$;
revoke all on function public.confirm_institution_email(text) from public, anon;
grant execute on function public.confirm_institution_email(text) to authenticated;

-- The member may withdraw a verified address at any time (privacy).
create function public.remove_student_affiliation(p_affiliation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
  if actor is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update public.student_affiliations set revoked_at = now(), revoked_reason = 'Removed by the account holder'
   where id = p_affiliation and user_id = actor and revoked_at is null;
  if not found then raise exception 'Affiliation unavailable' using errcode = '22023'; end if;
  perform private.sync_student_status(actor);
end $$;
revoke all on function public.remove_student_affiliation(uuid) from public, anon;
grant execute on function public.remove_student_affiliation(uuid) to authenticated;

-- Student status as the client may display it (own account only).
create function public.my_student_verification() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'verified_student', private.is_verified_student((select auth.uid())),
    'via_login_email', private.has_gisma_student_email((select auth.uid())),
    'affiliations', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'institution', i.name, 'email', a.email,
               'grants_student', a.grants_student, 'verified_at', a.verified_at, 'expires_at', a.expires_at)
             order by a.verified_at desc)
        from public.student_affiliations a join public.institutions i on i.id = a.institution_id
       where a.user_id = (select auth.uid()) and a.revoked_at is null), '[]'::jsonb),
    'pending_requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'institution_name', r.institution_name,
               'email_domain', r.email_domain, 'created_at', r.created_at) order by r.created_at desc)
        from public.institution_requests r
       where r.requester_id = (select auth.uid()) and r.status = 'pending'), '[]'::jsonb));
$$;
revoke all on function public.my_student_verification() from public, anon;
grant execute on function public.my_student_verification() to authenticated;

-- 9. University requests ---------------------------------------------------------
create function public.request_institution(
  p_name text, p_email_domain text, p_country_code text default null, p_website text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); v_domain text := lower(btrim(coalesce(p_email_domain, ''))); v_id uuid;
begin
  if actor is null or not exists (select 1 from public.profiles where id = actor) then
    raise exception 'Create your profile first' using errcode = '42501';
  end if;
  if private.is_suspended(actor) then raise exception 'Suspended accounts cannot send requests' using errcode = '42501'; end if;
  v_domain := regexp_replace(v_domain, '^.*@', '');
  if exists (select 1 from public.institution_email_domains d where d.domain = v_domain and d.active) then
    raise exception 'This university is already supported' using errcode = '22023';
  end if;
  perform private.consume_action(actor, 'institution_request', 5, interval '1 day');
  insert into public.institution_requests (requester_id, institution_name, country_code, email_domain, website)
  values (actor, btrim(p_name), nullif(upper(btrim(coalesce(p_country_code, ''))), ''), v_domain,
          nullif(btrim(coalesce(p_website, '')), ''))
  on conflict (requester_id, email_domain) where status = 'pending' do update set institution_name = excluded.institution_name
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.request_institution(text, text, text, text) from public, anon;
grant execute on function public.request_institution(text, text, text, text) to authenticated;

-- 10. Administration (platform admins only) ---------------------------------------
create function public.admin_list_institution_requests()
returns setof public.institution_requests language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin((select auth.uid())) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  return query select * from public.institution_requests where status = 'pending' order by created_at limit 500;
end $$;

create function public.admin_upsert_institution_domain(
  p_institution_name text, p_country_code text, p_website text, p_domain text,
  p_policy public.institution_domain_policy, p_include_subdomains boolean default false, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_institution uuid; v_domain text := lower(btrim(coalesce(p_domain, '')));
begin
  if not private.is_platform_admin((select auth.uid())) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_policy is null then raise exception 'A domain policy is required' using errcode = '22023'; end if;
  -- Consumer mail providers and bare public suffixes can never be institutions.
  if v_domain = any (array['gmail.com','googlemail.com','outlook.com','hotmail.com','live.com','msn.com',
       'yahoo.com','yahoo.de','icloud.com','me.com','aol.com','gmx.de','gmx.net','gmx.com','web.de','t-online.de',
       'freenet.de','posteo.de','mailbox.org','proton.me','protonmail.com','tutanota.com','tuta.io','zoho.com',
       'yandex.com','mail.ru','qq.com','163.com'])
     or v_domain ~ '^(co|ac|edu|gov|org|com|net|uni|sch)[.][a-z]{2}$' then
    raise exception 'This domain cannot be an institution domain' using errcode = '22023';
  end if;
  select id into v_institution from public.institutions
   where lower(btrim(name)) = lower(btrim(p_institution_name))
     and coalesce(country_code, '') = coalesce(nullif(upper(btrim(coalesce(p_country_code, ''))), ''), '');
  if not found then
    insert into public.institutions (name, country_code, website)
    values (btrim(p_institution_name), nullif(upper(btrim(coalesce(p_country_code, ''))), ''),
            nullif(btrim(coalesce(p_website, '')), ''))
    returning id into v_institution;
  end if;
  insert into public.institution_email_domains (domain, institution_id, policy, include_subdomains, active)
  values (v_domain, v_institution, p_policy, coalesce(p_include_subdomains, false), coalesce(p_active, true))
  on conflict (domain) do update set institution_id = excluded.institution_id, policy = excluded.policy,
    include_subdomains = excluded.include_subdomains, active = excluded.active, updated_at = now();
  -- A reclassification applies to existing affiliations, then status is re-derived.
  update public.student_affiliations set grants_student = (p_policy = 'students')
   where domain = v_domain and revoked_at is null and grants_student is distinct from (p_policy = 'students');
  -- Re-derive status for everyone whose address falls under this entry,
  -- including addresses verified under a broader parent domain.
  perform private.sync_student_status(a.user_id)
     from public.student_affiliations a
    where a.revoked_at is null and (a.domain = v_domain or split_part(lower(a.email), '@', 2) = v_domain
           or split_part(lower(a.email), '@', 2) like '%.' || v_domain);
  return v_institution;
end $$;

create function public.admin_review_institution_request(
  p_request uuid, p_decision text, p_note text,
  p_policy public.institution_domain_policy default null, p_include_subdomains boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid()); r public.institution_requests;
begin
  if not private.is_platform_admin(actor) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'reject') or char_length(btrim(coalesce(p_note, ''))) not between 5 and 500 then
    raise exception 'A decision and a note of 5 to 500 characters are required' using errcode = '22023';
  end if;
  select * into r from public.institution_requests where id = p_request and status = 'pending' for update;
  if not found then raise exception 'Request is missing or already reviewed' using errcode = '22023'; end if;
  if p_decision = 'approve' then
    if p_policy is null then
      raise exception 'Approving needs a domain policy (students, mixed or staff) checked by the administrator'
        using errcode = '22023';
    end if;
    perform public.admin_upsert_institution_domain(r.institution_name, r.country_code, r.website,
      r.email_domain, p_policy, p_include_subdomains, true);
  end if;
  update public.institution_requests
     set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
         review_note = btrim(p_note), reviewed_by = actor, reviewed_at = now()
   where id = r.id;
end $$;

create function public.admin_revoke_student_affiliation(p_affiliation uuid, p_reason text) returns void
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
  perform private.sync_student_status(v_user);
end $$;

revoke all on function public.admin_list_institution_requests(),
  public.admin_upsert_institution_domain(text, text, text, text, public.institution_domain_policy, boolean, boolean),
  public.admin_review_institution_request(uuid, text, text, public.institution_domain_policy, boolean),
  public.admin_revoke_student_affiliation(uuid, text) from public, anon;
grant execute on function public.admin_list_institution_requests(),
  public.admin_upsert_institution_domain(text, text, text, text, public.institution_domain_policy, boolean, boolean),
  public.admin_review_institution_request(uuid, text, text, public.institution_domain_policy, boolean),
  public.admin_revoke_student_affiliation(uuid, text) to authenticated;

-- 11. Seed: the one domain whose policy is already established ------------------
-- gisma-student.com is issued to GISMA students only. Staff domains are not
-- added here; administrators add further institutions after checking them.
insert into public.institutions (id, name, country_code, website)
values ('6a5d2c1e-0000-4000-8000-000000000001', 'GISMA University of Applied Sciences', 'DE', 'https://www.gisma.com');
insert into public.institution_email_domains (domain, institution_id, policy)
values ('gisma-student.com', '6a5d2c1e-0000-4000-8000-000000000001', 'students');

commit;
