-- Shared AI provider budget: requests AND tokens, per minute AND per day, across every
-- Edge instance. Groq's free tier can run out of tokens before it runs out of requests,
-- and the per-student quotas (5/min, 40/day) and the 5,000/day platform quota do not
-- bound tokens. stuora-assistant reserves before EVERY provider HTTP attempt (including
-- retries), receives a reservation id, and settles that id once with the provider-reported
-- token count afterwards. If a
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

-- One row per reservation: the windows it was charged to, so a settlement adjusts exactly
-- those windows and is applied at most once. No user or request content is stored.
create table private.ai_provider_reservations (
  id uuid primary key default gen_random_uuid(),
  provider text not null references private.ai_provider_limits(provider) on delete cascade,
  tokens integer not null check (tokens between 1 and 20000),
  minute_start timestamptz not null,
  day_start timestamptz not null,
  reserved_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz,
  used_tokens integer check (used_tokens between 0 and 20000),
  check ((settled_at is null) = (used_tokens is null))
);
create index ai_provider_reservations_reserved_at_idx on private.ai_provider_reservations (reserved_at);
alter table private.ai_provider_reservations enable row level security;
revoke all on private.ai_provider_reservations from public, anon, authenticated, service_role;

-- The budget clock. Separate so the session tests can replace it in a disposable test
-- cluster to cross minute and UTC-day boundaries deterministically. Not callable by any API
-- role; the reserve function (owner) calls it.
create function private.ai_budget_now()
returns timestamptz language sql volatile set search_path = '' as $$ select clock_timestamp() $$;
revoke all on function private.ai_budget_now() from public, anon, authenticated, service_role;

-- Reserve one request and p_tokens tokens. Returns the reservation id, or null if refused.
-- Atomic: the budget row is locked, so concurrent reservations can never together exceed
-- a limit. A refusal charges nothing.
create function public.reserve_ai_provider_call(p_provider text, p_tokens integer)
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

-- Settle a reservation with the provider-reported token count. Applied at most once:
-- unknown, repeated or concurrent settlements return false and change nothing. The
-- difference (refund or extra charge, never below zero) is applied only to the minute and
-- UTC-day windows the reservation was charged to, and only while that window is still the
-- budget's current one; a delayed settlement never touches a later window. The request
-- itself stays counted.
create function public.settle_ai_provider_call(p_reservation uuid, p_used integer)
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

revoke all on function public.reserve_ai_provider_call(text, integer) from public, anon, authenticated;
revoke all on function public.settle_ai_provider_call(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_provider_call(text, integer) to service_role;
grant execute on function public.settle_ai_provider_call(uuid, integer) to service_role;

commit;
