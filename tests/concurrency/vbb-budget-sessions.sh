#!/usr/bin/env bash
# Many Edge Function instances ask for VBB requests at once. VBB counts per access ID, so the limits
# must hold for all instances together, separately for stop searches and journeys.
source "$(dirname "$0")/cluster.sh"
start_cluster
fails=0; check() { [ "$2" = "$3" ] && echo "PASS  $1" || { echo "FAIL  $1 (expected $3, got $2)"; fails=$((fails+1)); }; }
admin() { sql_as supabase_admin -At -c "$1"; }
admin "create table public.t_log(service text, ok boolean); grant insert on public.t_log to service_role" >/dev/null
take() { admin "select public.take_vbb_request('$1','$2')"; }
used() { admin "select coalesce(sum(used),0) from private.vbb_usage where service='$1' and unit='$2'"; }
clear() { admin "truncate public.t_log; truncate private.vbb_usage" >/dev/null; }
fill() { admin "truncate private.vbb_usage; insert into private.vbb_usage values ('test','trip','$1',date_trunc('$1',now(),'UTC')-interval '$2',$3)" >/dev/null; }
url="postgresql:///gismate?host=$root&port=$port&user=service_role"
echo "insert into public.t_log select s, public.take_vbb_request('test',s) from (values ('location.name')) v(s);
insert into public.t_log select s, public.take_vbb_request('test',s) from (values ('trip')) v(s);" > "$root/both.sql"
(cd "$root" && pgbench "$url" -n -f both.sql -c 30 -j 2 -t 10 > out 2>&1) || { cat "$root/out"; fails=1; }
check "B1 30 instances, 600 requests: exactly 60 stop searches and 60 journeys" "$(admin "select string_agg(service||'='||n,' ' order by service) from (select service,count(*) filter (where ok) n from public.t_log group by 1) x")" "location.name=60 trip=60"
check "B2 the counters equal the requests admitted" "$(used location.name minute)/$(used location.name day)/$(used trip minute)/$(used trip day)" 60/60/60/60
fill minute "59 minutes" 60;  check "B3 hour: full 59 minutes later" "$(take test trip)" f
check "B4 a full journey budget leaves stop searches alone" "$(take test location.name)" t
fill minute "62 minutes" 60;  check "B5 hour: free again after it" "$(take test trip)" t
fill minute "23 hours" 720;   check "B6 day: 720 used 23 hours ago" "$(take test trip)" f
fill minute "25 hours" 720;   check "B7 day: free again after it" "$(take test trip)" t
fill day "31 days" 14400;     check "B8 month: 14,400 used 31 days ago" "$(take test trip)" f
fill day "33 days" 14400;     check "B9 month: free again after it" "$(take test trip)" t
fill day "365 days" 144000;   check "B10 year: 144,000 used 365 days ago" "$(take test trip)" f
fill day "368 days" 144000;   check "B11 year: free again, old rows removed" "$(take test trip)/$(used trip day)" t/1
clear
check "B12 production has no limits entered, so it is closed; unknown services too" "$(take production trip)$(take production location.name)$(take test other)$(admin "select public.take_vbb_request(null,null)")" ffff
for r in authenticated anon; do admin "select has_function_privilege('$r','public.take_vbb_request(text,text)','execute') or has_table_privilege('$r','private.vbb_usage','select,insert,update,delete')"; done | sort -u > "$root/p"
check "B13 members and visitors can neither call it nor read the tables" "$(cat "$root/p")" f
admin "select has_table_privilege('service_role','private.vbb_usage','select,insert,update,delete')" > "$root/p"; check "B14 Edge Functions can only use the function" "$(cat "$root/p")" f
# A stuck session must not hang a member's search: refused with an error after two seconds, which the function treats as "do not send".
printf "begin; select public.take_vbb_request('test','trip'); select pg_sleep(4); rollback;" | sql_as service_role >/dev/null & sleep 0.5
t0=$(date +%s%N); out=$(sql_as service_role -At -c "select public.take_vbb_request('test','trip')" 2>&1 || true); ms=$((($(date +%s%N)-t0)/1000000)); wait
grep -q 'lock timeout' <<< "$out" && [ $ms -lt 3500 ] && r=yes || r="no: $out $ms"; check "B15 waiting ends after two seconds" "$r" yes
check "B16 a cancelled request is not counted" "$(used trip minute)" 0
# A whole year of rows must stay fast.
admin "insert into private.vbb_usage select 'test','trip','day',date_trunc('day',now(),'UTC')-g*interval '1 day',300 from generate_series(40,360) g; insert into private.vbb_usage select 'test','trip','minute',date_trunc('minute',now())-g*interval '1 minute',1 from generate_series(70,700) g; analyze private.vbb_usage" >/dev/null
(cd "$root" && echo "select public.take_vbb_request('test','trip');" > t.sql && pgbench "$url" -n -f t.sql -c 1 -t 200 | grep 'latency average' | sed 's/^/INFO  with a year of history: /')
# Rollback and again: usage survives.
clear; take test trip >/dev/null
sql_as postgres -f "$repo/supabase/rollback/20261220020000_vbb_budget.down.sql"
check "B17 rollback removes the function and keeps the counters" "$(admin "select to_regprocedure('public.take_vbb_request(text,text)') is null")/$(used trip day)" t/1
sql_as postgres -f "$repo/supabase/migrations/20261220020000_vbb_budget.sql"; take test trip >/dev/null
check "B18 applied again: counting continues" "$(used trip day)" 2
echo "fails=$fails"; [ $fails -eq 0 ]
