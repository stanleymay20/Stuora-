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

errs=$(cat "$root"/r.* | grep -ciE 'error|deadlock|could not serialize' || true)
[ "$errs" = 0 ] && result "B3 no session failed (no deadlock or serialisation error)" PASS || result "B3 session errors" FAIL "($errs)"
echo "fails=$fails"; [ $fails -eq 0 ]
