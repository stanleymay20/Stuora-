#!/usr/bin/env bash
# Many Edge Function instances ask for the shared external-provider allowance at once. The limits
# live in the database, so they must hold for all instances together: 10 a minute per member,
# 120 a minute for the whole platform (VBB, events and city lookups share it).
source "$(dirname "$0")/cluster.sh"
start_cluster
fails=0; result() { echo "$2  $1 ${3:-}"; [ "$2" = PASS ] || fails=$((fails+1)); }
sql_as supabase_admin <<'SQL'
set session_replication_role = replica;
create function public.t_id(n int) returns uuid language sql immutable as $$ select ('a'||lpad(to_hex(n),7,'0')||'-0000-4000-8000-000000000000')::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select public.t_id(g),'q'||g||'@example.invalid',now() from generate_series(1,300) g;
insert into public.profiles(id,display_name,city) select public.t_id(g),'Member','Berlin' from generate_series(1,300) g;
create table public.t_log(member int, ok boolean, at timestamptz default clock_timestamp()); grant insert on public.t_log to service_role;
SQL
url="postgresql:///gismate?host=$root&port=$port&user=service_role"
run() { # script, clients, transactions per client
  (cd "$root" && pgbench "$url" -n -f "$1" -c "$2" -j 2 -t "$3" > "$1.out" 2>&1) || { cat "$root/$1.out"; return 1; }; }
count() { sql_as supabase_admin -At -c "select count(*) filter (where ok)||'/'||count(*) from public.t_log"; }
clear() { sql_as supabase_admin -c "truncate public.t_log; delete from private.service_request_windows"; }
# One member, 25 instances.
echo "insert into public.t_log(member,ok) select 1, public.consume_external_data_request(public.t_id(1));" > "$root/one.sql"
run one.sql 25 4; got=$(count); [ "$got" = 10/100 ] && result "Q1 one member, 25 parallel instances, 100 requests: exactly 10 admitted" PASS || result "Q1" FAIL "($got)"
clear
# 300 members, 30 instances: each member asks twice.
echo "\set m :client_id * 10 + random(1,10)
insert into public.t_log(member,ok) select :m, public.consume_external_data_request(public.t_id(:m));" > "$root/all.sql"
run all.sql 30 20; got=$(count); span=$(sql_as supabase_admin -At -c "select extract(epoch from max(at)-min(at))::int from public.t_log")
[ "$span" -lt 60 ] && [ "$got" = 120/600 ] && result "Q2 300 members, 30 parallel instances, 600 requests in ${span}s: exactly 120 admitted" PASS || result "Q2" FAIL "($got in ${span}s)"
# The next minute starts afresh, again for everyone together.
sql_as supabase_admin -c "truncate public.t_log; update private.service_request_windows set window_started_at = window_started_at - interval '61 seconds'"
run all.sql 30 10; got=$(count); [ "$got" = 120/300 ] && result "Q3 one minute later: 120 again, not more" PASS || result "Q3" FAIL "($got)"
echo "fails=$fails"; [ $fails -eq 0 ]
