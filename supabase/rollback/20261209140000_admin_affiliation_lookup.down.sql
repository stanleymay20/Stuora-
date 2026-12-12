-- Rollback for 20261209140000_admin_affiliation_lookup.sql (staging only).
-- Run before the 20261209130000 ... 20261209100000 rollbacks.
begin;
drop function if exists public.admin_find_student_affiliations(text);
commit;
