-- Undo 20261220030000. No data changes; R-09 is open again.
begin;
set local lock_timeout = '3s';
drop trigger if exists a_suspension_update_guard on public.student_groups;
drop trigger if exists a_student_update_guard on public.student_groups;
commit;
