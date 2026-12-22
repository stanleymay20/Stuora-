-- R-09. NOT APPROVED FOR STAGING: needs independent review and the owner's approval.
-- The guards against suspended and unconfirmed accounts ran only when a group was created. Its owner could
-- still change the name and description members see, and open a verified-only group with all past messages.
-- The same two guards now run before every change, for the function and for direct edits alike.
-- Unaffected: deleting one's own group, leaving, deleting one's messages or account, moderators, jobs without a user.
begin;
set local lock_timeout = '3s';
create trigger a_student_update_guard before update on public.student_groups
  for each row execute function private.reject_non_student_actor();
create trigger a_suspension_update_guard before update on public.student_groups
  for each row execute function private.reject_suspended_actor();
commit;
