-- Undo 20261220020000. LAST step of "Going back from the VBB budget" in docs/ga/STAGING_DEPLOYMENT_PLAN.md.
-- VBB access must be off first (VBB_ACCESS_ID removed and confirmed): an older external-data has no
-- limit of its own and would call VBB without one. VBB stays off until a function with the budget is back.
-- The two tables stay on purpose: they hold what was already used, and VBB goes on counting.
begin;
set local lock_timeout = '3s';
drop function if exists public.take_vbb_request(text, text);
commit;
