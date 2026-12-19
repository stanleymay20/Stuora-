-- Dropping the tables forgets what was already used today, and reinstalling would start a
-- second full allowance on the same provider day. So this refuses until 24 hours after the last
-- reservation. To switch the AI off at once, roll back or disable the Edge Function instead:
-- unused tables are harmless. (Reapplying the migration over existing tables fails as a whole
-- and changes nothing.)
begin;
do $$
declare v_last timestamptz;
begin
  if to_regclass('private.ai_provider_reservations') is null then return; end if;
  -- Nobody may reserve between this check and the drop.
  lock table private.ai_provider_budget, private.ai_provider_reservations in access exclusive mode;
  select max(reserved_at) into v_last from private.ai_provider_reservations;
  if v_last > now() - interval '24 hours' then
    raise exception 'Wait until % before removing the AI provider budget: usage from the last 24 hours would be forgotten', v_last + interval '24 hours' using errcode = '55000';
  end if;
end $$;
drop function if exists public.settle_ai_provider_call(uuid, integer);
drop function if exists public.reserve_ai_provider_call(text, integer);
drop function if exists private.ai_budget_now();
drop table if exists private.ai_provider_reservations;
drop table if exists private.ai_provider_budget;
drop table if exists private.ai_provider_limits;
commit;
