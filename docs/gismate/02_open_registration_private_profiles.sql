-- Candidate only. Run after 01 is committed. Does not widen the student catalogue.
-- Keep the existing hook name to preserve the hosted hook URI and its grants.
create or replace function public.hook_require_gisma_signup(event jsonb)
returns jsonb language plpgsql stable set search_path to '' as $$
begin
  if lower(btrim(coalesce(event -> 'user' ->> 'email', ''))) ~ '^[^@[:space:]]+@[^@[:space:].]+([.][^@[:space:].]+)+$' then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Use a valid email address.'));
end;
$$;
revoke all on function public.hook_require_gisma_signup(jsonb) from public, anon, authenticated;
grant execute on function public.hook_require_gisma_signup(jsonb) to supabase_auth_admin;

-- Separate the profile write guard from the shared student-only write guard.
-- Definer is needed for auth.users lookup, in an unexposed schema.
create or replace function private.guard_member_profile()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  actor uuid := (select auth.uid());
  confirmed boolean;
  institutional boolean;
begin
  -- Trusted migrations / admin operations keep existing behavior.
  if actor is null then return new; end if;
  if new.id <> actor then
    raise exception 'Profile belongs to another account' using errcode = '42501';
  end if;
  select exists (
    select 1 from auth.users u
    where u.id = actor and u.email_confirmed_at is not null
      and nullif(btrim(u.email), '') is not null
      and not coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false)
  ) into confirmed;
  institutional := confirmed and private.has_gisma_student_email(actor);
  if tg_op = 'INSERT' then
    if not confirmed or private.is_suspended(actor) then
      raise exception 'A confirmed, active email account is required' using errcode = '42501';
    end if;
    -- Never derive verified student status from client metadata.
    new.account_kind := case when institutional then 'student'::public.account_kind
                            else 'member'::public.account_kind end;
    new.student_status := 'unverified'::public.student_verification_status;
    if not institutional and new.is_discoverable then
      raise exception 'General member profiles are private in this release' using errcode = '42501';
    end if;
  else
    -- Do not permit a client or another RPC to change its own entitlements.
    if new.account_kind is distinct from old.account_kind
       or new.student_status is distinct from old.student_status then
      raise exception 'Membership and verification are managed by the server' using errcode = '42501';
    end if;
    -- Keep legacy protective self-service paths (hide profile/edit private bio).
    if not institutional and new.is_discoverable then
      raise exception 'General member profiles are private in this release' using errcode = '42501';
    end if;
    if (not confirmed or private.is_suspended(actor)) and new.is_discoverable then
      raise exception 'A confirmed, active email account is required' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_member_profile() from public, anon, authenticated;
drop trigger a_student_guard on public.profiles;
create trigger a_student_guard before insert or update on public.profiles
for each row execute function private.guard_member_profile();
-- Existing RLS, consent, suspended-identity triggers and grants remain unchanged.
-- No general-member access to legacy listings, conversations, groups or offers.
