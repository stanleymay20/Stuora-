#!/usr/bin/env bash
# The owner's backup command, on Linux and with the bash 3.2 and BSD tools of macOS. Uses a local
# stand-in database with invented accounts; never contacts a hosted project. Needs PostgreSQL 17 on
# macOS (any supported version on Linux), age, python3 and git. Must not run as root.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd -P)"; scripts="$repo/scripts/backup"; export PGBIN="${PGBIN:?PGBIN is required}"
root="$(cd "$(mktemp -d "${TMPDIR:-/tmp}/gbt.XXXXXX")" && pwd -P)"; chmod 700 "$root"; unset DB_URL
stop() { "$PGBIN/pg_ctl" -D "$root/src" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }; trap stop EXIT
fails=0; result() { echo "$2  $1 ${3:-}"; [ "$2" = PASS ] || fails=$((fails+1)); }
python3 "$repo/tests/backup_connection_test.py" >"$root/py" 2>&1 && result "K1 only the staging address is accepted" PASS || { result "K1" FAIL; tail -20 "$root/py"; }

# The real command: refusals before any connection. SECRET must never appear anywhere.
mkdir "$root/b" "$root/k" "$root/tmp" "$root/git"; git -C "$root/git" init -q
entry() { local address="$1"; shift; printf '%s\n' "$address" | env TMPDIR="$root/tmp" "$@" > "$root/out" 2>&1; }
cmd="$scripts/staging-backup-and-verify.sh"; ok="postgresql://postgres.uptjcspizukpjcoayhtn:SECRET@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"
refused() { # label, expected text, address, command...
  local label="$1" text="$2"; shift 2; local code=0; entry "$@" || code=$?
  [ $code = 2 ] && grep -q "$text" "$root/out" && ! grep -q SECRET "$root/out" && [ -z "$(ls -A "$root/tmp"; ls -A "$root/b")" ] && return 0
  echo "   $label: exit $code"; cat "$root/out"; return 1; }
other="${ok/uptjcspizukpjcoayhtn/abcdefghijklmnopqrst}"
{ refused "other project" "user does not belong" "$other" "$cmd" "$root/b" "$root/k" &&
  refused "EXPECTED_PROJECT is ignored" "user does not belong" "$other" EXPECTED_PROJECT=abcdefghijklmnopqrst "$cmd" "$root/b" "$root/k" &&
  refused "DB_URL is ignored" "user does not belong" "$other" DB_URL="$ok" "$cmd" "$root/b" "$root/k" &&
  refused "transaction pooler" "port must be 5432" "${ok/5432/6543}" "$cmd" "$root/b" "$root/k" &&
  refused "host override" "only one extra setting" "$ok?host=example.org" "$cmd" "$root/b" "$root/k"; } && result "K2 the command cannot be pointed elsewhere" PASS || result "K2" FAIL
{ refused "same folder" "another folder" "$ok" "$cmd" "$root/b" "$root/b" && refused "inside the repository" "Git repository" "$ok" "$cmd" "$repo/docs" "$root/k" &&
  refused "key inside another repository" "Git repository" "$ok" "$cmd" "$root/b" "$root/git" && refused "missing folder" "not found" "$ok" "$cmd" "$root/none" "$root/k" && refused "one folder" "usage" "$ok" "$cmd" "$root/b"; } && result "K3 backups and keys stay out of repositories and apart" PASS || result "K3" FAIL
# What an interrupted run left behind is removed; the folder of a running one is not.
mkdir "$root/tmp/gismate-plain.old" "$root/tmp/gismate-plain.run" "$root/tmp/unrelated"; echo plaintext > "$root/tmp/gismate-plain.old/app.dump"; echo 999999 > "$root/tmp/gismate-plain.old/pid"; echo $$ > "$root/tmp/gismate-plain.run/pid"
entry "$other" "$cmd" "$root/b" "$root/k" || true
[ "$(ls "$root/tmp" | tr '\n' ' ')" = "gismate-plain.run unrelated " ] && result "K4 plain text of an interrupted run is removed at the next start" PASS || result "K4" FAIL "($(ls "$root/tmp"))"; rm -rf "$root/tmp"/*

# A complete run of the shared part against the stand-in.
"$PGBIN/initdb" -D "$root/src" -U postgres -A trust --no-sync >/dev/null; port=$((20000 + RANDOM % 20000))
"$PGBIN/pg_ctl" -D "$root/src" -l "$root/log" -o "-c listen_addresses='' -k $root -p $port -c fsync=off -c TimeZone=UTC" -w start >/dev/null
src="postgresql:///postgres?host=$root&port=$port&user=postgres"; q() { PGOPTIONS="-c client_min_messages=warning" "$PGBIN/psql" "$src" -XqAt -v ON_ERROR_STOP=1 "$@"; }
q -f "$scripts/supabase-shim.sql" -f "$scripts/hosted-shape.sql"; for f in "$repo"/supabase/migrations/*.sql; do q -f "$f" >/dev/null; done
# The source answers in UTC like hosted Supabase; K6 restores on a "laptop" in Europe/Berlin.
# As on hosted Supabase (stuora-staging, 2026-12-21): default privileges owned by supabase_admin.
# backup-and-verify.sh restores into a brand-new cluster, which must still accept them.
q <<'SQL'
do $$ begin if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then create role supabase_admin; end if; end $$;
alter default privileges for role supabase_admin in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema private grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema private grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema private grant all on functions to postgres, anon, authenticated, service_role;
SQL
q <<'SQL'
insert into auth.users(id,email,encrypted_password,email_confirmed_at) select ('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,'person'||g||'@example.invalid','$2a$10$HASHMARKER',now() from generate_series(1,3) g;
insert into auth.identities(provider_id,user_id,identity_data,provider) select id::text,id,jsonb_build_object('email',email),'email' from auth.users;
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret) select gen_random_uuid(),id,'totp','verified',now(),now(),'FACTORMARKER' from auth.users limit 1;
insert into public.profiles(id,display_name,city) select id,'Name Marker','Berlin' from auth.users;
SQL
sid="$(q -c 'select system_identifier from pg_control_system()')"; age-keygen -o "$root/k/gismate-backup.key" 2>/dev/null
service() { printf '[gismate]\nhost=%s\nport=%s\nuser=postgres\ndbname=postgres\n' "$root" "$port" > "$1/service"; }
work() { rm -rf "$root/w"; mkdir -m 700 "$root/w"; service "$root/w"; }
work; code=0; "$scripts/backup-and-verify.sh" "$root/w/service" 1234567890 standin "$root/b" "$root/k/gismate-backup.key" "$root/w" > "$root/out" 2>&1 || code=$?
[ $code = 2 ] && grep -q "not the expected database" "$root/out" && [ -z "$(ls "$root/b")" ] && result "K5 another database that answers is refused before anything is read" PASS || { result "K5" FAIL "($code)"; cat "$root/out"; }
work; code=0; TZ=Europe/Berlin "$scripts/backup-and-verify.sh" "$root/w/service" "$sid" standin "$root/b" "$root/k/gismate-backup.key" "$root/w" > "$root/out" 2>&1 || code=$?
proof="$(ls "$root"/b/*.proof.txt 2>/dev/null | head -1)"; file="$(ls "$root"/b/*.tar.age 2>/dev/null | head -1)"
[ $code = 0 ] && grep -q "result         PASSED" "$proof" && grep -q "accounts 3, with password 3, identities 3, second factors 1, profiles 3" "$proof" && grep -q "without row security: 0" "$proof" && result "K6 backup, encryption, restore and comparison" PASS || { result "K6" FAIL "($code)"; tail -20 "$root/out"; }
mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }
{ [ "$(mode "$file")" = 600 ] && [ "$(mode "$proof")" = 600 ] && ! grep -aqE "HASHMARKER|FACTORMARKER|Name Marker|example.invalid" "$file" "$proof" "$root/out" && ! grep -qE "AGE-SECRET|age1|postgres://|host=" "$proof" "$root/out"; } && result "K7 outputs are private; proof and screen hold no personal data, key or address" PASS || result "K7" FAIL
[ ! -e "$root/w/service" ] && [ -z "$(ls -d "$root"/w/tmp.* 2>/dev/null)" ] && result "K8 the address file and the plain dumps are gone after the run" PASS || result "K8" FAIL "($(ls "$root/w"))"
# A damaged source (a profile without its account) must not produce a file that looks like a good backup.
q -c "set session_replication_role=replica; insert into public.profiles(id,display_name,city) values (gen_random_uuid(),'Orphan','Berlin')"; rm -f "$root"/b/*
work; code=0; "$scripts/backup-and-verify.sh" "$root/w/service" "$sid" standin "$root/b" "$root/k/gismate-backup.key" "$root/w" > "$root/out" 2>&1 || code=$?
[ $code != 0 ] && [ -z "$(ls "$root"/b/*.tar.age 2>/dev/null)" ] && result "K9 broken relationships: no backup file is left" PASS || { result "K9" FAIL "($code)"; tail -5 "$root/out"; }
echo "bash $(env bash -c 'echo $BASH_VERSION') on $(uname -s), $("$PGBIN/pg_dump" --version)"; echo "fails=$fails"; [ $fails -eq 0 ]
