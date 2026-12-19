#!/usr/bin/env bash
# Restore drill: proves the backup → encrypt → decrypt → restore path end to end against
# an ISOLATED throwaway PostgreSQL cluster (Unix socket only, no TCP, deleted afterwards).
# Uses synthetic rows only (example.invalid). Touches no hosted project.
#   scripts/backup/restore-drill.sh            (needs initdb/pg_ctl, pg_dump, pg_restore, psql, age)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; repo="$(cd "$here/../.." && pwd)"
PGBIN="${PGBIN:-$(pg_config --bindir 2>/dev/null || echo /usr/lib/postgresql/16/bin)}"
as_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
root="$(mktemp -d)"; chmod 755 "$root"; [ "$(id -u)" = 0 ] && chown postgres "$root"
cleanup() { as_pg "$PGBIN/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap cleanup EXIT
port=$((20000 + RANDOM % 20000)); sock="$root"
as_pg "$PGBIN/initdb" -D "$root/data" -U postgres -A trust --no-sync >/dev/null
as_pg "$PGBIN/pg_ctl" -D "$root/data" -l "$root/log" -o "-c listen_addresses='' -k $sock -p $port -c fsync=off" -w start >/dev/null
url() { echo "postgresql:///$1?host=$sock&port=$port&user=postgres"; }
export PGOPTIONS="-c client_min_messages=warning"
q() { psql "$(url "$1")" -X -q -v ON_ERROR_STOP=1 "${@:2}"; }
for db in src dst; do psql "$(url postgres)" -X -q -c "create database $db" ; q "$db" -f "$here/supabase-shim.sql"; done

# Source: every migration in order, then synthetic data.
for f in "$repo"/supabase/migrations/*.sql; do q src -f "$f" >/dev/null; done
q src <<'SQL'
begin;
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000000a', 'drill-a@example.invalid', now()),
  ('00000000-0000-4000-8000-00000000000b', 'drill-b@example.invalid', now()),
  ('00000000-0000-4000-8000-00000000000c', 'drill-c@example.invalid', null);
insert into public.profiles (id, display_name, city, is_discoverable) values
  ('00000000-0000-4000-8000-00000000000a', 'Drill A', 'Potsdam', true),
  ('00000000-0000-4000-8000-00000000000b', 'Drill B', 'Berlin', false);
insert into public.listings (id, owner_id, kind, status, title, city, price_cents) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-00000000000a', 'housing', 'active', 'Drill room ü ß', 'Potsdam', 50000),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-00000000000a', 'marketplace', 'draft', 'Drill draft', 'Potsdam', null);
insert into public.housing_details (listing_id, housing_type, rent_cents) values ('00000000-0000-4000-8000-0000000000a1', 'room', 50000);
insert into public.marketplace_details (listing_id) values ('00000000-0000-4000-8000-0000000000a2');
insert into public.conversations (id, creator_id) values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000a');
insert into public.conversation_members (conversation_id, user_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000000b');
insert into storage.objects (bucket_id, name) values ('listing-media', '00000000-0000-4000-8000-00000000000a/drill.webp');
commit;
SQL

age-keygen -o "$root/identity" 2>/dev/null; recipient="$(age-keygen -y "$root/identity")"
age-keygen -o "$root/wrong-identity" 2>/dev/null
DB_URL="$(url src)" RECIPIENT="$recipient" "$here/gismate-backup.sh" "$root/backup.tar.age"
if tar -tf "$root/backup.tar.age" >/dev/null 2>&1; then echo "FAIL: backup is readable without decryption" >&2; exit 1; fi
[ -n "${DRILL_KEEP:-}" ] && cp "$root/backup.tar.age" "$root/identity" "$DRILL_KEEP/"
TARGET_URL="$(url dst)" IDENTITY="$root/identity" "$here/gismate-restore.sh" "$root/backup.tar.age"

for db in src dst; do q "$db" -At -f "$here/restore-catalog.sql" > "$root/catalog.$db"; done
if ! diff -u "$root/catalog.src" "$root/catalog.dst" > "$root/catalog.diff"; then
  echo "FAIL: security catalogue differs after restore" >&2; cp "$root/catalog.diff" "${DRILL_DIFF_OUT:-/dev/null}" 2>/dev/null || true; head -40 "$root/catalog.diff" >&2; exit 1
fi
echo "catalogue identical: $(wc -l < "$root/catalog.src") entries (functions+ACLs, policies, triggers incl. auth/storage, RLS, table/schema/default ACLs)"

# Negative checks.
if TARGET_URL="$(url dst)" IDENTITY="$root/identity" "$here/gismate-restore.sh" "$root/backup.tar.age" >/dev/null 2>"$root/e1"; then echo "FAIL: restore into a non-empty target was allowed" >&2; exit 1; fi
grep -q refusing "$root/e1" || { echo "FAIL: unexpected refusal reason" >&2; cat "$root/e1" >&2; exit 1; }
if age -d -i "$root/wrong-identity" "$root/backup.tar.age" >/dev/null 2>&1; then echo "FAIL: wrong key decrypted the backup" >&2; exit 1; fi
cp "$root/backup.tar.age" "$root/tampered.age"; size=$(stat -c %s "$root/tampered.age")
printf 'X' | dd of="$root/tampered.age" bs=1 seek=$((size / 2)) conv=notrunc 2>/dev/null
if age -d -i "$root/identity" "$root/tampered.age" >/dev/null 2>&1; then echo "FAIL: tampered backup decrypted" >&2; exit 1; fi
echo "negative checks: non-empty target refused; wrong key rejected; tampered ciphertext rejected"
echo "RESTORE DRILL PASSED"
