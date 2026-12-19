begin;
drop trigger if exists service_window_parent_required on private.service_request_windows;
drop trigger if exists photo_window_parent_required on private.listing_photo_attempt_windows;
drop function if exists private.require_rate_window_parent();
drop trigger if exists listing_rate_windows_forgotten on public.listings;
drop function if exists private.forget_listing_rate_windows();
-- auth.users belongs to supabase_auth_admin: the migration role may create a
-- trigger there but only the owner may drop it. Keep the trigger and make its
-- function a no-op, so account deletion keeps working after rollback.
create or replace function private.forget_account_rate_windows() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  return old;
end $$;
revoke all on function private.forget_account_rate_windows() from public, anon, authenticated;
commit;
