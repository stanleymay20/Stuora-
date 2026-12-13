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
# Both paths must reject for the guard's exact reason. A transport failure,
# SQL typo or permission problem must not be mistaken for a successful test.
expect_missing_parent() {
  local label=$1 role=$2 stmt=$3
  if sql_as "$role" -v VERBOSITY=verbose -At -c "$stmt" >/dev/null 2>"$root/r1.err"; then
    result "$label" FAIL "(unexpected success)"
  elif grep -Eq 'ERROR:[[:space:]]+42501:[[:space:]]+Rate window parent unavailable' "$root/r1.err"; then
    result "$label" PASS
  else
    result "$label" FAIL "($(head -1 "$root/r1.err"))"
  fi
}
expect_missing_parent "R1 late deletion attempt" service_role "select public.consume_account_deletion_attempt('$U')"
expect_missing_parent "R1 late export" authenticated "set request.jwt.claim.sub = '$U'; select public.export_my_data()"
denied=$(q1 service_role "select public.consume_ai_request('$U'), public.consume_external_data_request('$U'), public.consume_listing_photo_attempt('$U', '$L')")
n=$(windows $U); nl=$(windows $L)
if [ "$denied" = 'f|f|f' ] && [ "$n" = 0 ] && [ "$nl" = 0 ]; then
  result "R1 all late requests refused without writing windows" PASS
else
  result "R1 late requests" FAIL "(responses $denied, account rows $n, listing rows $nl)"
fi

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
  cross join (values ('private.forget_account_rate_windows()'),('private.forget_listing_rate_windows()'),('private.require_rate_window_parent()')) w(f)
  where has_function_privilege(r, f::regprocedure, 'execute')")
dml=$(q1 supabase_admin "select string_agg(r || ':' || tbl, ' ') from (values ('anon'),('authenticated'),('service_role')) v(r)
  cross join (values ('private.service_request_windows'),('private.listing_photo_attempt_windows')) t(tbl)
  where has_table_privilege(r, tbl, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')")
[ -z "$leak" ] && [ -z "$dml" ] && result "R6 cleanup functions and windows are unreachable for anon/authenticated/service_role" PASS || result "R6 privileges" FAIL "($leak $dml)"

# R7  Reverse order: the deletion transaction is open first; a request arrives while it is uncommitted.
reverse_race() {  # $1 label, $2 commit|rollback, $3 user, $4 listing
  local U=$3 L=$4; seed $U $L
  ( sql_as supabase_auth_admin -At -c "begin; delete from auth.users where id = '$U'; select pg_sleep(2); $2;" >/dev/null 2>"$root/d.err" ) &
  local d=$!; sleep 0.5
  local out rc=0; out=$(sql_as service_role -v VERBOSITY=verbose -At -c "select public.consume_account_deletion_attempt('$U')" 2>&1) || rc=$?; wait $d || true
  local n; n=$(windows $U)
  if [ "$2" = commit ]; then
    [ $rc -ne 0 ] && grep -q '42501' <<<"$out" && [ "$n" = 0 ] && result "$1" PASS || result "$1" FAIL "(rc $rc, rows $n, ${out:0:80})"
  else
    [ $rc -eq 0 ] && [ "$out" = t ] && [ "$n" = 1 ] && result "$1" PASS || result "$1" FAIL "(rc $rc, rows $n, ${out:0:80})"
  fi
}
reverse_race "R7a request during an uncommitted deletion waits, then is refused once it commits" commit 00000000-0000-4000-8000-000000000009 00000000-0000-4000-8000-0000000000f9
reverse_race "R7b request during a deletion that rolls back waits, then succeeds normally" rollback 00000000-0000-4000-8000-00000000000a 00000000-0000-4000-8000-0000000000fa

# R8  Existing windows (the ON CONFLICT DO UPDATE path, not first use) are protected too.
race_existing() { local U=$1 L=$2; seed $U $L
  q1 service_role "select public.consume_ai_request('$U'), public.consume_listing_photo_attempt('$U', '$L')" >/dev/null
  ( sql_as service_role -At -c "begin; select public.consume_ai_request('$U'), public.consume_listing_photo_attempt('$U', '$L'); select pg_sleep(2); commit;" >/dev/null 2>&1 ) &
  local a=$!; sleep 0.5; local t0; t0=$(ms)
  q1 supabase_auth_admin "set statement_timeout = '10s'; delete from auth.users where id = '$U'" >/dev/null || true; local waited=$(( $(ms) - t0 )); wait $a || true
  local n=$(( $(windows $U) + $(windows $L) ))
  [ "$n" = 0 ] && [ $waited -ge 1000 ] && result "R8 in-flight update of existing windows during deletion: no orphan (waited ${waited} ms)" PASS \
    || result "R8 existing windows" FAIL "($n rows, waited ${waited} ms)"; }
race_existing 00000000-0000-4000-8000-00000000000b 00000000-0000-4000-8000-0000000000fb

# R9  Many writers plus a deletion: no deadlock, no orphan, every writer ends cleanly.
U=00000000-0000-4000-8000-00000000000c; L=00000000-0000-4000-8000-0000000000fc; seed $U $L
for i in 1 2 3 4 5 6; do ( sql_as service_role -At -c "begin; select public.consume_ai_request('$U'), public.consume_external_data_request('$U'), public.consume_listing_photo_attempt('$U', '$L'); select pg_sleep(0.$i); commit;" >/dev/null 2>"$root/w$i.err" || true ) & done
sleep 0.2; ( q1 supabase_auth_admin "set statement_timeout = '15s'; delete from auth.users where id = '$U'" >/dev/null 2>"$root/del.err" || true ) & 
for i in 1 2 3 4 5 6; do ( sql_as service_role -At -c "select public.consume_ai_request('$U')" >/dev/null 2>"$root/x$i.err" || true ) & done; wait
dl=$(cat "$root"/w?.err "$root"/x?.err "$root"/del.err | grep -ci deadlock || true); other=$(cat "$root"/w?.err "$root"/x?.err "$root"/del.err | grep -i error | grep -vc "Rate window parent unavailable" || true)
n=$(( $(windows $U) + $(windows $L) )); gone=$(q1 supabase_admin "select count(*) from auth.users where id = '$U'")
[ "$dl" = 0 ] && [ "$other" = 0 ] && [ "$n" = 0 ] && [ "$gone" = 0 ] && result "R9 12 writers racing one deletion: account deleted, 0 orphans, 0 deadlocks, only the guard's refusals" PASS \
  || result "R9 many writers" FAIL "(deadlocks $dl, other errors $other, rows $n, user rows $gone)"

# R10 Applying the migration twice (without rollback) succeeds and leaves one copy of each trigger.
if sql_as postgres -f "$mig" >/dev/null 2>"$root/r10.err" && sql_as postgres -f "$mig" >/dev/null 2>>"$root/r10.err"; then
  c=$(q1 supabase_admin "select count(*) from pg_trigger where tgname in ('service_window_parent_required','photo_window_parent_required','listing_rate_windows_forgotten','account_rate_windows_forgotten')")
  [ "$c" = 4 ] && result "R10 migration is idempotent (4 triggers, one each)" PASS || result "R10 idempotent" FAIL "($c triggers)"
else result "R10 migration applied twice" FAIL "($(grep -m1 ERROR "$root/r10.err"))"; fi

echo "fails=$fails"; [ $fails -eq 0 ]
