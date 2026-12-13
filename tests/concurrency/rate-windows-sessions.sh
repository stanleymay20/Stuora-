#!/usr/bin/env bash
# Two real PostgreSQL sessions race account/listing deletion against quota consumption.
# Requires PostgreSQL 16 binaries. Local, isolated, synthetic data only (example.invalid).
#   tests/concurrency/rate-windows-sessions.sh       -> one RESULT line per check; exit 1 if any FAIL
source "$(dirname "$0")/cluster.sh"
start_cluster
fails=0
result() { if [ "$2" = PASS ]; then echo "PASS  $1"; else echo "FAIL  $1 ${3:-}"; fails=$((fails+1)); fi; }
q1() { sql_as "$1" -At -c "$2"; }

seed() {   # $1 user uuid, $2 listing uuid
  sql_as supabase_admin <<SQL
begin;
insert into auth.users (id, email, email_confirmed_at) values ('$1', 'race-$1@example.invalid', now());
insert into public.profiles (id, display_name, city, is_discoverable) values ('$1', 'Race', 'Berlin', false);
insert into public.listings (id, owner_id, kind, status, title, city, price_cents) values ('$2', '$1', 'marketplace', 'active', 'Race item', 'Berlin', 100);
insert into public.marketplace_details (listing_id) values ('$2');
commit;
SQL
}
windows() { q1 supabase_admin "select (select count(*) from private.service_request_windows where scope_key = '$1') + (select count(*) from private.listing_photo_attempt_windows where scope_key = '$1')"; }
ms() { date +%s%3N; }

# R0  Supabase roles: the auth owner deletes; the trigger (EXECUTE revoked from clients) still runs and cleans up.
U=00000000-0000-4000-8000-000000000001; L=00000000-0000-4000-8000-0000000000f1; seed $U $L
q1 service_role "select public.consume_ai_request('$U'), public.consume_account_deletion_attempt('$U'), public.consume_listing_photo_attempt('$U', '$L')" >/dev/null
before=$(windows $U)
if q1 supabase_auth_admin "delete from auth.users where id = '$U'" 2>"$root/r0.err"; then
  [ "$(windows $U)" = 0 ] && [ "$(windows $L)" = 0 ] && result "R0 deletion as supabase_auth_admin removes $before account windows and the listing window" PASS \
    || result "R0 deletion as supabase_auth_admin" FAIL "(account rows left: $(windows $U), listing rows left: $(windows $L))"
else result "R0 deletion as supabase_auth_admin" FAIL "($(head -1 "$root/r0.err"))"; fi

# R1  Late write: a request authenticated before deletion completes after it (no overlap).
U=00000000-0000-4000-8000-000000000002; L=00000000-0000-4000-8000-0000000000f2; seed $U $L
q1 supabase_auth_admin "delete from auth.users where id = '$U'"
q1 service_role "select public.consume_account_deletion_attempt('$U')" >/dev/null
q1 service_role "select public.consume_ai_request('$U'), public.consume_external_data_request('$U'), public.consume_listing_photo_attempt('$U', '$L')" >/dev/null
sql_as authenticated -At -c "set request.jwt.claim.sub = '$U'; select public.export_my_data()" >/dev/null 2>&1 || true
n=$(windows $U); [ "$n" = 0 ] && result "R1 late requests after deletion recreate no account windows" PASS || result "R1 late requests after deletion recreate no account windows" FAIL "($n rows recreated)"

# R2  Overlap: session A consumes inside an open transaction; session B deletes the account meanwhile.
race_account() {  # $1 label, $2 consume SQL
  local U=$3 L=$4; seed $U $L
  ( sql_as service_role -At -c "begin; select $2; select pg_sleep(2); commit;" >/dev/null 2>"$root/a.err" ) &
  local a=$!; sleep 0.5; local t0; t0=$(ms)
  q1 supabase_auth_admin "set statement_timeout = '10s'; delete from auth.users where id = '$U'" >/dev/null 2>"$root/b.err"; local rc=$?
  local waited=$(( $(ms) - t0 )); wait $a
  local n; n=$(windows $U)
  if [ $rc -ne 0 ]; then result "$1" FAIL "(delete failed: $(head -1 "$root/b.err"))"
  elif [ "$n" = 0 ]; then result "$1 (delete waited ${waited} ms)" PASS
  else result "$1" FAIL "($n orphan rows; delete waited ${waited} ms)"; fi
}
race_account "R2a AI request in flight during deletion leaves no orphan"          "public.consume_ai_request('00000000-0000-4000-8000-000000000003')"           00000000-0000-4000-8000-000000000003 00000000-0000-4000-8000-0000000000f3
race_account "R2b deletion attempt in flight during deletion leaves no orphan"    "public.consume_account_deletion_attempt('00000000-0000-4000-8000-000000000004')" 00000000-0000-4000-8000-000000000004 00000000-0000-4000-8000-0000000000f4
race_account "R2c photo attempt in flight during deletion leaves no orphan"       "public.consume_listing_photo_attempt('00000000-0000-4000-8000-000000000005', null)" 00000000-0000-4000-8000-000000000005 00000000-0000-4000-8000-0000000000f5

# R3  Overlap on a listing: photo attempt in flight while the owner deletes the listing.
U=00000000-0000-4000-8000-000000000006; L=00000000-0000-4000-8000-0000000000f6; seed $U $L
( sql_as service_role -At -c "begin; select public.consume_listing_photo_attempt('$U', '$L'); select pg_sleep(2); commit;" >/dev/null ) &
a=$!; sleep 0.5; t0=$(ms); q1 supabase_admin "set statement_timeout = '10s'; delete from public.listings where id = '$L'" >/dev/null; waited=$(( $(ms) - t0 )); wait $a
n=$(windows $L); [ "$n" = 0 ] && result "R3 listing deletion during an in-flight photo attempt leaves no listing window (waited ${waited} ms)" PASS \
  || result "R3 listing deletion during an in-flight photo attempt leaves no listing window" FAIL "($n orphan rows)"

# R4  Legitimate enforcement is unchanged for live accounts, also under concurrency.
U=00000000-0000-4000-8000-000000000007; L=00000000-0000-4000-8000-0000000000f7; seed $U $L
g0=$(q1 supabase_admin "select coalesce(sum(used),0) from private.service_request_windows where scope = 'ai_global_day'")
for i in 1 2 3 4 5 6 7 8; do ( q1 service_role "select public.consume_ai_request('$U')" > "$root/c$i" ) & done; wait
ok=$(cat "$root"/c? | grep -c '^t$' || true)
g1=$(q1 supabase_admin "select coalesce(sum(used),0) from private.service_request_windows where scope = 'ai_global_day'")
[ "$ok" = 5 ] && [ $((g1 - g0)) = 5 ] && result "R4 8 concurrent AI requests from one live account: exactly 5 admitted, global charged 5" PASS \
  || result "R4 concurrent per-account limit" FAIL "(admitted $ok, global +$((g1 - g0)))"
# a live account's windows survive anything except its own deletion
sql_as supabase_auth_admin -c "update auth.users set email = 'changed-$U@example.invalid' where id = '$U'"
[ "$(q1 service_role "select public.consume_ai_request('$U')")" = f ] && result "R4 a live account stays limited after other changes" PASS || result "R4 a live account stays limited" FAIL

# R5  Rollback and reinstall run as the non-superuser migration role; the auth trigger is kept, then validated.
mig="$repo/supabase/migrations/20261213150000_forget_deleted_rate_windows.sql"
down="$repo/supabase/rollback/20261213150000_forget_deleted_rate_windows.down.sql"
if sql_as postgres -f "$down" >/dev/null 2>"$root/r5.err" && sql_as postgres -f "$mig" >/dev/null 2>>"$root/r5.err"; then
  U=00000000-0000-4000-8000-000000000008; L=00000000-0000-4000-8000-0000000000f8; seed $U $L
  q1 service_role "select public.consume_ai_request('$U')" >/dev/null; q1 supabase_auth_admin "delete from auth.users where id = '$U'"
  t=$(q1 supabase_admin "select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal")
  [ "$(windows $U)" = 0 ] && [ "$t" = "account_rate_windows_forgotten,employer_address_changed" ] && result "R5 rollback + reinstall as postgres (non-superuser); cleanup works again" PASS \
    || result "R5 rollback + reinstall" FAIL "(rows $(windows $U), triggers $t)"
else result "R5 rollback + reinstall as postgres" FAIL "($(head -1 "$root/r5.err"))"; fi

# R6  No client role can call the cleanup functions or touch the windows directly.
leak=$(q1 supabase_admin "select string_agg(r || ':' || f, ' ') from (values ('anon'),('authenticated'),('service_role')) v(r)
  cross join (values ('private.forget_account_rate_windows()'),('private.forget_listing_rate_windows()')) w(f)
  where has_function_privilege(r, f::regprocedure, 'execute')")
dml=$(q1 supabase_admin "select string_agg(r, ' ') from (values ('anon'),('authenticated')) v(r) where has_table_privilege(r, 'private.service_request_windows', 'delete')")
[ -z "$leak" ] && [ -z "$dml" ] && result "R6 cleanup functions and windows are unreachable for anon/authenticated/service_role" PASS || result "R6 privileges" FAIL "($leak $dml)"

echo "fails=$fails"; [ $fails -eq 0 ]
