-- R-12. NOT APPROVED FOR STAGING: needs independent review and the owner's approval.
-- A group for verified students only could be opened to all members; whoever joined then read its past
-- messages, files and member list. Privacy by design: a group that already has any of these stays
-- verified-only. Its owner can create a separate open group. An empty group may still be opened, and any
-- group may still be narrowed. Enforced here, so the function and direct edits are covered alike.
begin;
set local lock_timeout = '3s';
create function private.keep_verified_group_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.audience = 'verified_students' and new.audience = 'members' and (
       exists (select 1 from public.student_group_messages m where m.group_id = old.id)
    or exists (select 1 from public.student_group_files f where f.group_id = old.id)
    or exists (select 1 from public.student_group_members m where m.group_id = old.id and m.user_id <> old.owner_id)) then
    raise exception 'This group already has messages, files or members for verified students only. Create a new open group instead.'
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.keep_verified_group_history() from public, anon, authenticated;
-- "b_": runs after the suspension and confirmation guards, so their message wins for such accounts.
create trigger b_group_history_guard before update of audience on public.student_groups
  for each row execute function private.keep_verified_group_history();
commit;
