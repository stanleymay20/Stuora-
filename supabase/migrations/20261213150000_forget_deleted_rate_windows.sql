-- Rate-limit windows keyed by an account or listing exist only to throttle that
-- live account or listing. Auth never reuses a user UUID and listings never reuse
-- an id, so after deletion those rows throttle nothing: they are pseudonymous
-- personal data (who used the assistant, feeds, export or photo upload, and when)
-- kept without purpose, and they made every account deletion leave residue.
--
-- This removes exactly those rows when the account or listing is deleted:
--   * only the per-account / per-listing scopes listed below (an allowlist; a new
--     scope is not removed unless it is added here deliberately);
--   * only the deleted id's own key;
--   * platform-wide windows (key 'all') are never touched, so shared budgets and
--     provider limits are unaffected;
--   * nothing runs for a live account, so no one can reset their own limits. A
--     replacement account already starts with fresh windows under a new UUID
--     whether or not old rows exist, so keeping them prevented no abuse.
-- Security retention that DOES serve a purpose is unchanged: suspended identity
-- fingerprints (private.suspended_identities) and the Auth audit log.
begin;

create or replace function private.forget_account_rate_windows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.service_request_windows
   where scope_key = old.id::text
     and scope in ('ai_student_minute', 'ai_student_day', 'ext_student_minute', 'ext_student_day',
                   'delete_attempt_hour', 'export_student_day');
  delete from private.listing_photo_attempt_windows
   where scope_key = old.id::text
     and scope in ('student_minute', 'student_hour');
  return old;
end $$;
revoke all on function private.forget_account_rate_windows() from public, anon, authenticated;

create or replace function private.forget_listing_rate_windows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.listing_photo_attempt_windows
   where scope = 'listing_hour' and scope_key = old.id::text;
  return old;
end $$;
revoke all on function private.forget_listing_rate_windows() from public, anon, authenticated;

drop trigger if exists listing_rate_windows_forgotten on public.listings;
create trigger listing_rate_windows_forgotten after delete on public.listings
  for each row execute function private.forget_listing_rate_windows();

-- auth.users belongs to supabase_auth_admin: this role may create a trigger there
-- but cannot drop it, so a rollback keeps the trigger and makes the function a
-- no-op. Reinstalling therefore creates the trigger only when it is absent and
-- otherwise accepts it only if it is exactly this trigger and enabled.
do $$
declare t record;
begin
  select tr.tgfoid, tr.tgtype, tr.tgnargs, tr.tgenabled, tr.tgqual is null as unconditional
    into t from pg_catalog.pg_trigger tr
   where tr.tgrelid = 'auth.users'::regclass and tr.tgname = 'account_rate_windows_forgotten' and not tr.tgisinternal;
  if not found then
    create trigger account_rate_windows_forgotten after delete on auth.users
      for each row execute function private.forget_account_rate_windows();
  elsif t.tgfoid <> 'private.forget_account_rate_windows()'::regprocedure
     or t.tgtype <> 9            -- ROW | DELETE, AFTER
     or t.tgnargs <> 0
     or not t.unconditional then
    raise exception 'auth.users trigger account_rate_windows_forgotten exists with an unexpected definition';
  elsif t.tgenabled <> 'O' then
    raise exception 'auth.users trigger account_rate_windows_forgotten is not enabled (tgenabled=%); ask supabase_auth_admin to enable it', t.tgenabled;
  end if;
end $$;

-- A writer can outlive the eligibility check in its caller. Serialize the
-- counter upsert with parent deletion, including the first use of a scope.
-- All existing bump functions use INSERT ON CONFLICT. Shared budgets skip
-- this check. Changes to a counter's identity must also validate the new key.
create or replace function private.require_rate_window_parent() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'listing_photo_attempt_windows' and new.scope = 'listing_hour' then
    perform 1 from public.listings where id = new.scope_key::uuid for key share;
  elsif (tg_table_name = 'service_request_windows' and new.scope in
         ('ai_student_minute', 'ai_student_day', 'ext_student_minute', 'ext_student_day',
          'delete_attempt_hour', 'export_student_day'))
     or (tg_table_name = 'listing_photo_attempt_windows' and new.scope in ('student_minute', 'student_hour')) then
    perform 1 from auth.users where id = new.scope_key::uuid for key share;
  else
    return new;
  end if;
  if not found or new.scope_key <> (new.scope_key::uuid)::text then
    raise exception 'Rate window parent unavailable' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.require_rate_window_parent() from public, anon, authenticated, service_role;
drop trigger if exists service_window_parent_required on private.service_request_windows;
drop trigger if exists photo_window_parent_required on private.listing_photo_attempt_windows;
create trigger service_window_parent_required before insert or update of scope, scope_key
  on private.service_request_windows for each row execute function private.require_rate_window_parent();
create trigger photo_window_parent_required before insert or update of scope, scope_key
  on private.listing_photo_attempt_windows for each row execute function private.require_rate_window_parent();

commit;
