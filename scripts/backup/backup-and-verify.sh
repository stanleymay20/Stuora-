#!/usr/bin/env bash
# The part shared by the staging entry point and its tests. Not a command for people:
# use staging-backup-and-verify.sh, which fixes the project and checks the address.
#
#   backup-and-verify.sh <service file> <system identifier> <label> <backup folder> <key file> <private work folder>
#
# The database must answer with exactly this system identifier before anything is read.
# Works with the bash 3.2 and BSD tools of macOS as well as on Linux.
set -euo pipefail
[ $# = 6 ] || { echo "internal script; use staging-backup-and-verify.sh" >&2; exit 2; }
service="$1"; identifier="$2"; label="$3"; dest="$4"; key="$5"; tmp="$6"
here="$(cd "$(dirname "$0")" && pwd -P)"; umask 077
trap '"$PGBIN/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 129' HUP
export PG_DUMP="$PGBIN/pg_dump" PG_RESTORE="$PGBIN/pg_restore" PSQL="$PGBIN/psql" TMPDIR="$tmp"
remote() { PGSERVICEFILE="$service" "$PSQL" service=gismate -XAt -v ON_ERROR_STOP=1 -c "$1"; }
answer="$(remote "select current_setting('server_version_num')::int/10000 || ' ' || (select system_identifier from pg_control_system())" 2>"$tmp/connect.err")" || {
  # The server's message can repeat the user name; only its kind is shown.
  echo "could not connect or identify the database" >&2; exit 1; }
[ "${answer#* }" = "$identifier" ] || { echo "refused: this is not the expected database ($label); nothing was read" >&2; exit 2; }
major="${answer%% *}"
[ "$major" = "$("$PG_DUMP" --version | sed -E 's/^[^0-9]*([0-9]+).*/\1/')" ] || { echo "the database runs PostgreSQL $major; install that version" >&2; exit 2; }
stamp="$(date -u +%Y%m%dT%H%M%SZ)"; name="gismate-$label-$stamp"; out="$dest/$name.tar.age"
[ ! -e "$out" ] || { echo "file exists: $name" >&2; exit 2; }
echo "1/3 backing up ..." >&2
PGSERVICEFILE="$service" DB_URL=service=gismate RECIPIENT="$(age-keygen -y "$key")" "$here/gismate-backup.sh" "$tmp/backup.age" >/dev/null
rm -f "$service"   # the password is not needed any more
echo "2/3 restoring into a local throwaway database ..." >&2
"$PGBIN/initdb" -D "$tmp/data" -U postgres -A trust --no-sync >/dev/null
"$PGBIN/pg_ctl" -D "$tmp/data" -l "$tmp/log" -o "-c listen_addresses='' -k $tmp -p 54329" -w start >/dev/null
local_url="postgresql:///postgres?host=$tmp&port=54329&user=postgres"
"$PSQL" "$local_url" -Xq -v ON_ERROR_STOP=1 -f "$here/supabase-shim.sql" -f "$here/hosted-shape.sql"
verified="$(TARGET_URL="$local_url" IDENTITY="$key" "$here/gismate-restore.sh" "$tmp/backup.age")"
echo "3/3 checking relationships and security settings ..." >&2
ask() { "$PSQL" "$local_url" -XAt -v ON_ERROR_STOP=1 -c "$1"; }
orphans="$(ask "select (select count(*) from public.profiles p where not exists(select 1 from auth.users u where u.id=p.id)) + (select count(*) from public.listings l where not exists(select 1 from public.profiles p where p.id=l.owner_id)) + (select count(*) from auth.identities i where not exists(select 1 from auth.users u where u.id=i.user_id)) + (select count(*) from auth.mfa_factors f where not exists(select 1 from auth.users u where u.id=f.user_id))")"
open_tables="$(ask "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and not c.relrowsecurity")"
rules="$(ask "select (select count(*) from pg_policies where schemaname in ('public','storage'))||' rules, '||(select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','private','auth','storage'))||' triggers, '||(select count(*) from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace))||' functions'")"
files="$(ask 'select count(*) from storage.objects')"
counts="$(ask "select 'accounts '||(select count(*) from auth.users)||', with password '||(select count(*) from auth.users where encrypted_password<>'')||', identities '||(select count(*) from auth.identities)||', second factors '||(select count(*) from auth.mfa_factors)||', profiles '||(select count(*) from public.profiles)||', listings '||(select count(*) from public.listings)")"
"$PGBIN/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true
result=PASSED; [ "$orphans" = 0 ] && [ "$open_tables" = 0 ] || result=FAILED
# Only a verified backup gets its final name.
[ "$result" = PASSED ] && mv "$tmp/backup.age" "$out" || out="$tmp/backup.age"
sum="$( (sha256sum "$out" 2>/dev/null || shasum -a 256 "$out") | cut -d' ' -f1)"
dirty="$(git -C "$here" status --porcelain -- . 2>/dev/null | head -1)"
{ echo "GISMATE backup proof (no personal data, no address, no key)"; echo "database       $label, system identifier $identifier, PostgreSQL $major"; echo "recovery point $stamp (UTC, backup started)"
  echo "file           $name.tar.age, $(wc -c < "$out" | tr -d ' ') bytes, encrypted with age"; echo "sha256         $sum"
  echo "restore        $verified"; echo "rows           $counts"; echo "broken links   $orphans"; echo "security       $rules; tables without row security: $open_tables"
  echo "stored files   $files listed (their contents are NOT in this backup)"; echo "tool commit    $(git -C "$here" rev-parse HEAD 2>/dev/null || echo unknown)${dirty:+ WITH LOCAL CHANGES}"; echo "result         $result"; } > "$dest/$name.proof.txt"
cat "$dest/$name.proof.txt"
[ "$result" = PASSED ] || { echo "FAILED: the backup was discarded" >&2; exit 1; }
[ "$files" = 0 ] || echo "NOTE: $files stored files need their own copy; see docs/ga/STORAGE_OBJECT_RECOVERY.md" >&2
