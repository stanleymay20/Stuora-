-- Shared AI provider budget: requests AND tokens, per minute AND per day, across every
-- Edge instance. Groq's free tier can run out of tokens before it runs out of requests,
-- and the per-student quotas (5/min, 40/day) and the 5,000/day platform quota do not
-- bound tokens. stuora-assistant reserves before EVERY provider HTTP attempt (including
-- retries) and settles with the provider-reported token count afterwards. If a
-- reservation is refused, or cannot be made, no provider is called: keyword search answers.
--
-- Limits are 90% of the published free tiers (verify against the provider console before
-- enabling; adjust the rows below, not the functions):
--   groq (openai/gpt-oss-20b): 30 req/min, 1,000 req/day, 8,000 tokens/min, 200,000 tokens/day
--   cloudflare (Workers AI, fallback; neuron-based, approximated conservatively)
-- Day windows follow UTC midnight.
begin;

create table private.ai_provider_limits (
  provider text primary key check (provider in ('groq', 'cloudflare')),
  minute_requests integer not null check (minute_requests between 0 and 10000),
  minute_tokens integer not null check (minute_tokens between 0 and 10000000),
  day_requests integer not null check (day_requests between 0 and 1000000),
  day_tokens integer not null check (day_tokens between 0 and 100000000)
);
insert into private.ai_provider_limits values
  ('groq', 27, 7200, 900, 180000),
  ('cloudflare', 20, 20000, 300, 100000);

create table private.ai_provider_budget (
  provider text primary key references private.ai_provider_limits(provider) on delete cascade,
  minute_start timestamptz not null default '-infinity',
  minute_requests integer not null default 0 check (minute_requests >= 0),
  minute_tokens integer not null default 0 check (minute_tokens >= 0),
  day_start timestamptz not null default '-infinity',
  day_requests integer not null default 0 check (day_requests >= 0),
  day_tokens integer not null default 0 check (day_tokens >= 0)
);
alter table private.ai_provider_limits enable row level security;
alter table private.ai_provider_budget enable row level security;
revoke all on private.ai_provider_limits, private.ai_provider_budget from public, anon, authenticated, service_role;

-- Reserve one request and p_tokens tokens. Atomic: the budget row is locked, so concurrent
-- reservations can never together exceed a limit.
create function public.reserve_ai_provider_call(p_provider text, p_tokens integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  l private.ai_provider_limits%rowtype;
  b private.ai_provider_budget%rowtype;
  v_now timestamptz := clock_timestamp();
  v_minute timestamptz := date_trunc('minute', v_now);
  v_day timestamptz := date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC';
begin
  select * into l from private.ai_provider_limits where provider = p_provider;
  if not found or p_tokens is null or p_tokens < 1 or p_tokens > 20000 then return false; end if;
  insert into private.ai_provider_budget (provider) values (p_provider) on conflict (provider) do nothing;
  select * into b from private.ai_provider_budget where provider = p_provider for update;
  if b.minute_start <> v_minute then b.minute_start := v_minute; b.minute_requests := 0; b.minute_tokens := 0; end if;
  if b.day_start <> v_day then b.day_start := v_day; b.day_requests := 0; b.day_tokens := 0; end if;
  if b.minute_requests + 1 > l.minute_requests or b.minute_tokens + p_tokens > l.minute_tokens
     or b.day_requests + 1 > l.day_requests or b.day_tokens + p_tokens > l.day_tokens then
    update private.ai_provider_budget set minute_start = b.minute_start, minute_requests = b.minute_requests, minute_tokens = b.minute_tokens,
      day_start = b.day_start, day_requests = b.day_requests, day_tokens = b.day_tokens where provider = p_provider;
    return false;
  end if;
  update private.ai_provider_budget set minute_start = b.minute_start, minute_requests = b.minute_requests + 1, minute_tokens = b.minute_tokens + p_tokens,
    day_start = b.day_start, day_requests = b.day_requests + 1, day_tokens = b.day_tokens + p_tokens where provider = p_provider;
  return true;
end $$;

-- Replace a reservation with the provider-reported token count (refund or extra charge).
-- Only within the windows the reservation was made in; never below zero. The request
-- itself stays counted.
create function public.settle_ai_provider_call(p_provider text, p_reserved integer, p_used integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_delta integer; v_now timestamptz := clock_timestamp();
begin
  if p_reserved is null or p_used is null or p_reserved not between 1 and 20000 or p_used not between 0 and 20000 then return; end if;
  v_delta := p_used - p_reserved;
  update private.ai_provider_budget set
    minute_tokens = case when minute_start = date_trunc('minute', v_now) then greatest(0, minute_tokens + v_delta) else minute_tokens end,
    day_tokens = case when day_start = date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC' then greatest(0, day_tokens + v_delta) else day_tokens end
  where provider = p_provider;
end $$;

revoke all on function public.reserve_ai_provider_call(text, integer) from public, anon, authenticated;
revoke all on function public.settle_ai_provider_call(text, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_provider_call(text, integer) to service_role;
grant execute on function public.settle_ai_provider_call(text, integer, integer) to service_role;

commit;
