-- Rollback for 20261209150000_am_i_platform_admin.sql (staging only).
-- Run before the 20261209140000 ... 20261209100000 rollbacks.
begin;
drop function if exists public.am_i_platform_admin();
commit;
