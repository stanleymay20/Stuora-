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
cleanup() { for d in data target; do as_pg "$PGBIN/pg_ctl" -D "$root/$d" -m immediate stop >/dev/null 2>&1 || true; done; rm -rf "$root"; }
trap cleanup EXIT
port=$((20000 + RANDOM % 20000)); port2=$((port + 1)); sock="$root"
as_pg "$PGBIN/initdb" -D "$root/data" -U postgres -A trust --no-sync >/dev/null
as_pg "$PGBIN/pg_ctl" -D "$root/data" -l "$root/log" -o "-c listen_addresses='' -k $sock -p $port -c fsync=off -c TimeZone=UTC" -w start >/dev/null
# The target is a separate, brand-new cluster in another time zone, as on the owner's machine
# (hosted Supabase answers in UTC, a laptop in Germany in Europe/Berlin). Also: roles are cluster-wide,
# so a target inside the source's cluster would silently inherit every role the source has.
as_pg "$PGBIN/initdb" -D "$root/target" -U postgres -A trust --no-sync >/dev/null
as_pg "$PGBIN/pg_ctl" -D "$root/target" -l "$root/log2" -o "-c listen_addresses='' -k $sock -p $port2 -c fsync=off -c TimeZone=Europe/Berlin" -w start >/dev/null
url() { case "$1" in dst) echo "postgresql:///dst?host=$sock&port=$port2&user=postgres";; target) echo "postgresql:///postgres?host=$sock&port=$port2&user=postgres";;
  *) echo "postgresql:///$1?host=$sock&port=$port&user=postgres";; esac; }
export PGOPTIONS="-c client_min_messages=warning"
q() { psql "$(url "$1")" -X -q -v ON_ERROR_STOP=1 "${@:2}"; }
psql "$(url postgres)" -X -q -c "create database src"; psql "$(url target)" -X -q -c "create database dst"
for db in src dst; do q "$db" -f "$here/supabase-shim.sql" -f "$here/hosted-shape.sql"; done

# Hosted Supabase gives its platform role supabase_admin default privileges in public and private
# (read from stuora-staging 2026-12-21). pg_dump writes them out, so the restore target must know
# the role. Only the source gets them here; the target must cope through hosted-shape.sql.
q src <<'SQL'
do $$ begin if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then create role supabase_admin; end if; end $$;
create schema if not exists private;
alter default privileges for role supabase_admin in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema private grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema private grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges for role supabase_admin in schema private grant all on functions to postgres, anon, authenticated, service_role;
SQL
# Source: every migration in order, then synthetic data.
for f in "$repo"/supabase/migrations/*.sql; do q src -f "$f" >/dev/null; done
q src <<'SQL'
begin;
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-00000000000a', 'drill-a@example.invalid', now()),
  ('00000000-0000-4000-8000-00000000000b', 'drill-b@example.invalid', now()),
  ('00000000-0000-4000-8000-00000000000c', 'drill-c@example.invalid', null),
  ('00000000-0000-4000-8000-00000000000d', 'drill-d@example.invalid', now());
update auth.users set encrypted_password = '$2a$10$drilldrilldrilldrilldrilldrilldrilldrilldrilldrilldri', aud = 'authenticated', role = 'authenticated',
  raw_app_meta_data = '{"provider":"email"}', created_at = now() where id <> '00000000-0000-4000-8000-00000000000c';
insert into auth.identities (provider_id, user_id, identity_data, provider, created_at)
  select id::text, id, jsonb_build_object('sub', id, 'email', upper(email)), 'email', now() from auth.users;
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values
  ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000a', 'Phone', 'totp', 'verified', now(), now(), 'DRILLSECRET');
insert into public.profiles (id, display_name, city, is_discoverable) values
  ('00000000-0000-4000-8000-00000000000a', 'Drill A', 'Potsdam', true),
  ('00000000-0000-4000-8000-00000000000b', 'Drill B', 'Berlin', false),
  ('00000000-0000-4000-8000-00000000000d', 'Drill D', 'Berlin', false);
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
# Deterministic concurrent-write regression: mutate the source after the first
# dump finishes but before the platform dump and manifest begin. In particular,
# deleting D must not leave the archive with D's profile but no auth.users row.
cat > "$root/pg-dump-race" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
"$REAL_PG_DUMP" "$@"
for arg in "$@"; do
  if [ "$arg" = "--schema=public" ]; then
    "$REAL_PSQL" "$RACE_DB_URL" -X -q -v ON_ERROR_STOP=1 <<'SQL'
begin;
delete from auth.users where id='00000000-0000-4000-8000-00000000000d';
update public.profiles set display_name='Drill B updated during backup'
  where id='00000000-0000-4000-8000-00000000000b';
commit;
SQL
    : > "$RACE_MARKER"
    break
  fi
done
SH
chmod 700 "$root/pg-dump-race"
REAL_PG_DUMP="${PG_DUMP:-pg_dump}" REAL_PSQL="${PSQL:-psql}" RACE_DB_URL="$(url src)" \
  RACE_MARKER="$root/mutation-done" DB_URL="$(url src)" RECIPIENT="$recipient" \
  PG_DUMP="$root/pg-dump-race" "$here/gismate-backup.sh" "$root/backup.tar.age"
[ -f "$root/mutation-done" ] || { echo "FAIL: concurrent mutation did not run" >&2; exit 1; }
if tar -tf "$root/backup.tar.age" >/dev/null 2>&1; then echo "FAIL: backup is readable without decryption" >&2; exit 1; fi
[ -n "${DRILL_KEEP:-}" ] && cp "$root/backup.tar.age" "$root/identity" "$DRILL_KEEP/"
TARGET_URL="$(url dst)" IDENTITY="$root/identity" "$here/gismate-restore.sh" "$root/backup.tar.age"

# The source actually changed; restored app and platform rows are from BEFORE
# that commit. Without the shared snapshot this must fail (FK or manifest).
d_id='00000000-0000-4000-8000-00000000000d'
b_id='00000000-0000-4000-8000-00000000000b'
[ "$(q src -At -c "select count(*) from auth.users where id='$d_id'")" = 0 ]
[ "$(q dst -At -c "select count(*) from auth.users where id='$d_id'")" = 1 ]
[ "$(q dst -At -c "select count(*) from public.profiles where id='$d_id'")" = 1 ]
[ "$(q src -At -c "select display_name from public.profiles where id='$b_id'")" = "Drill B updated during backup" ]
[ "$(q dst -At -c "select display_name from public.profiles where id='$b_id'")" = "Drill B" ]
[ "$(q dst -At -c "select count(*)||'/'||count(i.id)||'/'||count(*) filter (where u.encrypted_password like '\$2a\$10\$%')||'/'||bool_and(i.email=u.email) from auth.users u join auth.identities i on i.user_id=u.id")" = "4/4/3/true" ]
[ "$(q dst -At -c "select friendly_name||secret from auth.mfa_factors")" = "PhoneDRILLSECRET" ]
echo "accounts: 4 users with their sign-in identities, password hashes and second factor restored"
echo "shared snapshot: concurrent account deletion and profile update excluded from restored archive"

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
