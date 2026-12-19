-- Restores the functions of 20261213190000 exactly. Counters and ledger are kept.
-- The old functions can deadlock, so provider calls must stop first:
--   1. switch the assistant off (STUORA_AI_ASSISTANT) or redeploy the function version from before the budget;
--   2. wait five minutes, so that every call has ended (one call is cut off after seconds);
--   3. run this file. It refuses while a reservation is younger than five minutes.
-- Keep the assistant off, or reapply the migration, before provider calls start again.
begin;
set local lock_timeout = '3s';
do $$
declare v_last timestamptz;
begin
  -- Nobody may reserve or settle between this check and the commit.
  lock table private.ai_provider_budget, private.ai_provider_reservations in exclusive mode;
  select max(reserved_at) into v_last from private.ai_provider_reservations;
  if v_last > now() - interval '5 minutes' then
    raise exception 'AI provider calls are still running: switch the assistant off and wait until %', v_last + interval '5 minutes' using errcode = '55000';
  end if;
end $$;

create or replace function public.reserve_ai_provider_call(p_provider text, p_tokens integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  l private.ai_provider_limits%rowtype;
  b private.ai_provider_budget%rowtype;
  v_now timestamptz;
  v_minute timestamptz;
  v_day timestamptz;
  v_id uuid;
begin
  select * into l from private.ai_provider_limits where provider = p_provider;
  if not found or p_tokens is null or p_tokens < 1 or p_tokens > 20000 then return null; end if;
  insert into private.ai_provider_budget (provider) values (p_provider) on conflict (provider) do nothing;
  select * into b from private.ai_provider_budget where provider = p_provider for update;
  -- Sample the time only once the row lock is held. A caller that waited for the lock across
  -- a minute or UTC-day boundary would otherwise carry a time from before the wait, see the
  -- window that a later holder already advanced, and reset the counters to its stale window,
  -- erasing that holder's charges.
  v_now := private.ai_budget_now();
  v_minute := date_trunc('minute', v_now);
  v_day := date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC';
  -- Windows only ever move forwards. If the clock reads earlier than the stored window,
  -- the current (later) window is charged, which is the conservative choice.
  if v_minute > b.minute_start then b.minute_start := v_minute; b.minute_requests := 0; b.minute_tokens := 0; end if;
  if v_day > b.day_start then b.day_start := v_day; b.day_requests := 0; b.day_tokens := 0; end if;
  if b.minute_requests + 1 > l.minute_requests or b.minute_tokens + p_tokens > l.minute_tokens
     or b.day_requests + 1 > l.day_requests or b.day_tokens + p_tokens > l.day_tokens then
    update private.ai_provider_budget set minute_start = b.minute_start, minute_requests = b.minute_requests, minute_tokens = b.minute_tokens,
      day_start = b.day_start, day_requests = b.day_requests, day_tokens = b.day_tokens where provider = p_provider;
    return null;
  end if;
  update private.ai_provider_budget set minute_start = b.minute_start, minute_requests = b.minute_requests + 1, minute_tokens = b.minute_tokens + p_tokens,
    day_start = b.day_start, day_requests = b.day_requests + 1, day_tokens = b.day_tokens + p_tokens where provider = p_provider;
  insert into private.ai_provider_reservations (provider, tokens, minute_start, day_start)
    values (p_provider, p_tokens, b.minute_start, b.day_start) returning id into v_id;
  -- Keep the ledger small: reservations older than two days are no longer needed.
  delete from private.ai_provider_reservations where id in (
    select id from private.ai_provider_reservations where reserved_at < v_now - interval '2 days' limit 100);
  return v_id;
end $$;

create or replace function public.settle_ai_provider_call(p_reservation uuid, p_used integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r private.ai_provider_reservations%rowtype; v_delta integer;
begin
  if p_reservation is null or p_used is null or p_used not between 0 and 20000 then return false; end if;
  update private.ai_provider_reservations set settled_at = clock_timestamp(), used_tokens = p_used
   where id = p_reservation and settled_at is null returning * into r;
  if not found then return false; end if;
  v_delta := p_used - r.tokens;
  update private.ai_provider_budget set
    minute_tokens = case when minute_start = r.minute_start then greatest(0, minute_tokens + v_delta) else minute_tokens end,
    day_tokens = case when day_start = r.day_start then greatest(0, day_tokens + v_delta) else day_tokens end
  where provider = r.provider;
  return true;
end $$;

commit;
