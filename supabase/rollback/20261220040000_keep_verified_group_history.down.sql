-- Undo 20261220040000. No data changes; verified-only groups with history can be opened again (R-12).
begin;
set local lock_timeout = '3s';
drop trigger if exists b_group_history_guard on public.student_groups;
drop function if exists private.keep_verified_group_history();
commit;
