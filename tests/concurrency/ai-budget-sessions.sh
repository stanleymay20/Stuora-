#!/usr/bin/env bash
# Many PostgreSQL sessions reserve the shared AI provider budget at once (as parallel Edge
# instances would). Supabase role split as in cluster.sh; calls run as service_role.
source "$(dirname "$0")/cluster.sh"
start_cluster
fails=0
result() { if [ "$2" = PASS ]; then echo "PASS  $1"; else echo "FAIL  $1 ${3:-}"; fails=$((fails+1)); fi; }
race() {  # $1 sessions, $2 tokens each -> number admitted
  rm -f "$root"/r.*; for i in $(seq 1 "$1"); do ( sql_as service_role -At -c "select public.reserve_ai_provider_call('groq', $2)" > "$root/r.$i" 2>&1 || true ) & done; wait
  cat "$root"/r.* | grep -cE '^[0-9a-f-]{36}$' || true; }
reset() { sql_as supabase_admin -c "delete from private.ai_provider_budget; update private.ai_provider_limits set minute_requests=$1, minute_tokens=$2, day_requests=$3, day_tokens=$4 where provider='groq'"; }
# The budget clock is replaced IN THIS DISPOSABLE CLUSTER ONLY by a table the test controls,
# so no test depends on where the real minute or day boundary falls. (With the real clock, a
# run that straddled a minute boundary while B4's holder kept its transaction open correctly
# admitted the waiters into the NEW minute, and the fixed count looked like a lost update.)
sql_as supabase_admin -q -c "create table private.test_clock (t timestamptz not null); insert into private.test_clock values ('2026-12-13 12:00:00+00');
  grant select on private.test_clock to postgres;
  create or replace function private.ai_budget_now() returns timestamptz language sql volatile set search_path = '' as \$\$ select t from private.test_clock \$\$;"
clock() { sql_as supabase_admin -q -c "update private.test_clock set t = '$1'"; }
clock '2026-12-13 12:00:20+00'

reset 7 1000000 900 1000000
n=$(race 20 10); used=$(sql_as supabase_admin -At -c "select minute_requests from private.ai_provider_budget where provider='groq'")
[ "$n" = 7 ] && [ "$used" = 7 ] && result "B1 20 simultaneous reservations, minute limit 7: exactly 7 admitted and counted" PASS || result "B1 request limit under concurrency" FAIL "(admitted $n, counted $used)"

reset 1000 1000000 900 5000
n=$(race 12 1424); used=$(sql_as supabase_admin -At -c "select day_tokens from private.ai_provider_budget where provider='groq'")
[ "$n" = 3 ] && [ "$used" = 4272 ] && result "B2 12 simultaneous 1,424-token reservations, day tokens 5,000: exactly 3 admitted (4,272 tokens)" PASS || result "B2 token limit under concurrency" FAIL "(admitted $n, tokens $used)"

# B4 Guaranteed overlap: one session reserves and holds its transaction open while 10 others
# reserve the same row. Without the row lock they would read the stale count and overwrite it.
reset 3 1000000 900 1000000
rm -f "$root"/r.*
( sql_as service_role -At -c "begin; select public.reserve_ai_provider_call('groq', 10); select pg_sleep(1.5); commit;" > "$root/r.hold" 2>&1 || true ) &
sleep 0.4
for i in $(seq 1 10); do ( sql_as service_role -At -c "select public.reserve_ai_provider_call('groq', 10)" > "$root/r.$i" 2>&1 || true ) & done; wait
n=$(cat "$root"/r.* | grep -cE '^[0-9a-f-]{36}$' || true); used=$(sql_as supabase_admin -At -c "select minute_requests from private.ai_provider_budget where provider='groq'")
[ "$n" = 3 ] && [ "$used" = 3 ] && result "B4 overlapping transactions, limit 3: exactly 3 admitted and counted (no lost update)" PASS || result "B4 overlap" FAIL "(admitted $n, counted $used)"

# B5 Ten sessions settle the SAME reservation at once (e.g. a retried settle): applied exactly once.
reset 1000 1000000 900 1000000
rid=$(sql_as service_role -At -c "select public.reserve_ai_provider_call('groq', 1424)")
for i in $(seq 1 10); do ( sql_as service_role -At -c "select public.settle_ai_provider_call('$rid', 400)" > "$root/s.$i" 2>&1 || true ) & done; wait
applied=$(cat "$root"/s.* | grep -c '^t$' || true); tok=$(sql_as supabase_admin -At -c "select day_tokens from private.ai_provider_budget where provider='groq'")
[ "$applied" = 1 ] && [ "$tok" = 400 ] && result "B5 10 simultaneous settlements of one reservation: applied once (1,424 -> 400 tokens)" PASS || result "B5 idempotent settlement" FAIL "(applied $applied, tokens $tok)"
cat "$root"/s.* >> "$root/r.settle"

# B6/B7 Boundary while waiting for the lock (controlled clock). Timeline:
#   clock = just before the boundary; reservation r0 is charged to the old window;
#   H locks the budget row and holds it; W calls reserve and waits for the lock (it starts
#   before the boundary); the clock crosses the boundary; H reserves (advancing the window) and
#   commits; W proceeds. W must charge the NEW window and must not reset H's charge.
#   Finally r0 is settled late (used 0): only windows it was charged to may change.
boundary() {  # $1 before, $2 after -> "minute_start|min_req|min_tok|day_start|day_req|day_tok|admitted|w_windows_ok"
  reset 1000 1000000 900 1000000; clock "$1"
  local r0; r0=$(sql_as service_role -At -c "select public.reserve_ai_provider_call('groq', 1000)")
  rm -f "$root"/r.hold "$root"/r.wait
  ( sql_as supabase_admin -At -c "begin; select 1 from private.ai_provider_budget where provider = 'groq' for update; select pg_sleep(1.2); select public.reserve_ai_provider_call('groq', 100); commit;" > "$root/r.hold" 2>&1 || true ) &
  sleep 0.3
  ( sql_as service_role -At -c "select public.reserve_ai_provider_call('groq', 100)" > "$root/r.wait" 2>&1 || true ) &
  sleep 0.3; clock "$2"; wait
  sql_as service_role -At -c "select public.settle_ai_provider_call('$r0', 0)" >> "$root/r.settle" 2>&1 || true
  local wid; wid=$(grep -oE '^[0-9a-f-]{36}$' "$root/r.wait" || echo none)
  local adm; adm=$(cat "$root/r.hold" "$root/r.wait" | grep -cE '^[0-9a-f-]{36}$' || true)
  sql_as supabase_admin -At -c "select to_char(b.minute_start at time zone 'UTC','YYYY-MM-DD HH24:MI'), b.minute_requests, b.minute_tokens, to_char(b.day_start at time zone 'UTC','YYYY-MM-DD'), b.day_requests, b.day_tokens, $adm,
      coalesce((select r.minute_start = b.minute_start and r.day_start = b.day_start from private.ai_provider_reservations r where r.id::text = '$wid'), false)
    from private.ai_provider_budget b where provider = 'groq'"; }

got=$(boundary '2026-12-13 12:00:59.9+00' '2026-12-13 12:01:00.1+00')
# r0 1000 tokens in 12:00 (late settle refunds the day only); H and W 100 each in 12:01.
exp='2026-12-13 12:01|2|200|2026-12-13|3|200|2|t'
[ "$got" = "$exp" ] && result "B6 minute boundary during the lock wait: waiter charges 12:01, holder's charge kept, late settle leaves 12:01 alone" PASS || result "B6 minute boundary" FAIL "(got $got, expected $exp)"

got=$(boundary '2026-12-13 23:59:59.9+00' '2026-12-14 00:00:00.1+00')
# r0 in 13 Dec (both windows old: late settle changes nothing); H and W in 14 Dec 00:00.
exp='2026-12-14 00:00|2|200|2026-12-14|2|200|2|t'
[ "$got" = "$exp" ] && result "B7 UTC-day boundary during the lock wait: waiter charges 14 Dec, holder's charge kept, late settle leaves 14 Dec alone" PASS || result "B7 UTC-day boundary" FAIL "(got $got, expected $exp)"

# B8 A clock reading earlier than the stored window (clock step back) charges the current
# window instead of rewinding it.
reset 1000 1000000 900 1000000; clock '2026-12-14 00:05:00+00'
sql_as service_role -At -c "select public.reserve_ai_provider_call('groq', 10)" > /dev/null
clock '2026-12-14 00:04:00+00'; sql_as service_role -At -c "select public.reserve_ai_provider_call('groq', 10)" > /dev/null
got=$(sql_as supabase_admin -At -c "select to_char(minute_start at time zone 'UTC','HH24:MI'), minute_requests, minute_tokens from private.ai_provider_budget where provider='groq'")
[ "$got" = '00:05|2|20' ] && result "B8 clock earlier than the stored window: no rewind, current window charged" PASS || result "B8 no rewind" FAIL "(got $got)"

errs=$(cat "$root"/r.* | grep -ciE 'error|deadlock|could not serialize' || true)
[ "$errs" = 0 ] && result "B3 no session failed (no deadlock or serialisation error)" PASS || result "B3 session errors" FAIL "($errs)"
echo "fails=$fails"; [ $fails -eq 0 ]
