-- VBB-01. NOT APPROVED FOR STAGING: needs independent review and the owner's approval.
-- VBB limits each access ID per service and hour, day (12 x hour), month (20 x day) and year (10 x month):
-- github.com/OpenDataVBB/hafas-api-doku. One row here = one request that really goes to VBB.
-- Rolling windows, rounded up: whichever way VBB cuts its hours and months, we stay below.
-- Nothing about members or searches is stored, only counts.
begin;
set local lock_timeout = '3s';
-- Kept by the rollback, so that going back and forth never forgets what was already used.
create table if not exists private.vbb_limits (
  environment text not null check (environment in ('test','production')),
  service text not null check (service in ('location.name','trip')),
  per_hour int not null check (per_hour > 0),
  per_day int not null check (per_day >= per_hour),
  per_month int not null check (per_month >= per_day),
  per_year int not null check (per_year >= per_month),
  source text not null check (length(source) between 10 and 300),
  primary key (environment, service)
);
create table if not exists private.vbb_usage (
  environment text not null check (environment in ('test','production')),
  service text not null check (service in ('location.name','trip')),
  unit text not null check (unit in ('minute','day')),
  starts_at timestamptz not null,
  used int not null check (used > 0),
  primary key (environment, service, unit, starts_at)
);
alter table private.vbb_limits enable row level security;
alter table private.vbb_usage enable row level security;
revoke all on private.vbb_limits, private.vbb_usage from public, anon, authenticated, service_role;
-- Test system: documented 65 an hour; we stop at 60. There is deliberately no production row:
-- production stays closed until the limits given to our own access ID are known and entered.
insert into private.vbb_limits values
  ('test','location.name',60,720,14400,144000,'VBB documentation 2.53, test system 65 an hour, reduced to 60'),
  ('test','trip',60,720,14400,144000,'VBB documentation 2.53, test system 65 an hour, reduced to 60')
on conflict do nothing;

create function public.take_vbb_request(p_environment text, p_service text) returns boolean
language plpgsql security definer set search_path='' set lock_timeout='2s' as $$
declare l private.vbb_limits; stamp timestamptz; v_minute timestamptz; v_day timestamptz;
begin
  select * into l from private.vbb_limits where environment = p_environment and service = p_service;
  if not found then return false; end if;
  -- One at a time per service; the two services do not wait for each other.
  perform pg_advisory_xact_lock(20261220, hashtext(p_environment || '/' || p_service));
  stamp := clock_timestamp();
  v_minute := date_trunc('minute', stamp);
  v_day := date_trunc('day', stamp, 'UTC');
  delete from private.vbb_usage where environment = p_environment and service = p_service
    and (unit = 'minute' and starts_at < v_minute - interval '24 hours' or unit = 'day' and starts_at < v_day - interval '366 days');
  if exists (select 1 from (
      select coalesce(sum(used) filter (where unit = 'minute' and starts_at >= v_minute - interval '60 minutes'), 0) h,
             coalesce(sum(used) filter (where unit = 'minute'), 0) d,
             coalesce(sum(used) filter (where unit = 'day' and starts_at >= v_day - interval '31 days'), 0) m,
             coalesce(sum(used) filter (where unit = 'day'), 0) y
      from private.vbb_usage where environment = p_environment and service = p_service) u
    where u.h >= l.per_hour or u.d >= l.per_day or u.m >= l.per_month or u.y >= l.per_year) then return false; end if;
  insert into private.vbb_usage values (p_environment, p_service, 'minute', v_minute, 1), (p_environment, p_service, 'day', v_day, 1)
  on conflict (environment, service, unit, starts_at) do update set used = private.vbb_usage.used + 1;
  return true;
end $$;
revoke all on function public.take_vbb_request(text, text) from public, anon, authenticated;
grant execute on function public.take_vbb_request(text, text) to service_role;
commit;
