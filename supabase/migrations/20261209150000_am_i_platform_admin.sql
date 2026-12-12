-- GISMATE administration: lets the app show the administration panel to
-- platform administrators only. DRAFT FOR STAGING REVIEW. Requires 20261209100000.
-- Returns only the caller's own status; every admin_* function still checks
-- private.is_platform_admin itself, so this is a display hint, not a grant.
begin;

create function public.am_i_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin((select auth.uid()));
$$;
revoke all on function public.am_i_platform_admin() from public, anon;
grant execute on function public.am_i_platform_admin() to authenticated;

commit;
