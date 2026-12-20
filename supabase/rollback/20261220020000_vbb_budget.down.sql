-- Undo 20261220020000. First redeploy the previous external-data, or journey search stays closed
-- (it refuses when the budget cannot be asked; events, jobs and cities keep working).
-- The two tables stay on purpose: they hold what was already used, and VBB goes on counting.
begin;
set local lock_timeout = '3s';
drop function if exists public.take_vbb_request(text, text);
commit;
