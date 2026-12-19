#!/usr/bin/env bash
# One command for the owner: back up staging, restore it into a throwaway local database,
# compare every table, and write a proof file that contains no personal data.
#
#   scripts/backup/staging-backup-and-verify.sh <folder for the backup>
#
# Needs: PostgreSQL 17 (server and client) and age on this computer.
#   macOS: brew install postgresql@17 age      Ubuntu: postgresql-17 and age
# Asks for the database connection string without showing it. It is never written to disk,
# printed or put on a command line. Take it from Supabase > Connect > Session pooler.
set -euo pipefail
project="${EXPECTED_PROJECT:-uptjcspizukpjcoayhtn}"   # stuora-staging. Nothing else is accepted.
dest="${1:?usage: staging-backup-and-verify.sh <folder for the backup>}"
here="$(cd "$(dirname "$0")" && pwd)"; umask 077
case "$(cd "$dest" 2>/dev/null && pwd || echo missing)" in missing) echo "folder not found: $dest" >&2; exit 2;; "$(cd "$here/../.." && pwd)"*) echo "choose a folder outside the repository" >&2; exit 2;; esac
PGBIN="${PGBIN:-$(for d in /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin /usr/lib/postgresql/17/bin; do [ -x "$d/initdb" ] && echo "$d" && break; done)}"
[ -x "$PGBIN/initdb" ] && command -v age >/dev/null && command -v age-keygen >/dev/null || { echo "PostgreSQL 17 (server) and age are required" >&2; exit 2; }
if [ -z "${DB_URL:-}" ]; then printf 'Staging connection string (input is hidden): ' >&2; IFS= read -rs DB_URL; echo >&2; fi
# Wrong project, or the pooler mode that cannot hold a snapshot: stop before connecting.
case "$DB_URL" in *"$project"*) ;; *) echo "this is not the staging project ($project); nothing was done" >&2; exit 2;; esac
case "$DB_URL" in *:6543/*) echo "use the session pooler (port 5432), not the transaction pooler" >&2; exit 2;; esac
# Hand the address to the tools through a private service file, not through their arguments.
tmp="$(mktemp -d)"; chmod 700 "$tmp"
cleanup() { "$PGBIN/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT; trap 'exit 130' INT TERM
export PG_DUMP="$PGBIN/pg_dump" PG_RESTORE="$PGBIN/pg_restore" PSQL="$PGBIN/psql" PGCONNECT_TIMEOUT=20
python3 - "$tmp/service" <<'PY' 3<<<"$DB_URL"
import os, sys
from urllib.parse import urlsplit, unquote, parse_qsl
u = urlsplit(os.fdopen(3).read().strip())
f = {'host': u.hostname, 'port': u.port or 5432, 'user': unquote(u.username or ''), 'password': unquote(u.password or ''), 'dbname': unquote(u.path.lstrip('/')) or 'postgres', **dict(parse_qsl(u.query))}
if not f['host'].startswith('/'): f.setdefault('sslmode', 'require')
fd = os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
os.write(fd, ('[staging]\n' + ''.join(f'{k}={v}\n' for k, v in f.items())).encode())
PY
unset DB_URL; export PGSERVICEFILE="$tmp/service"
major="$("$PSQL" service=staging -XAt -c 'show server_version_num' | cut -c1-2)" || { echo "could not connect to staging" >&2; exit 1; }
[ "$major" = "$("$PGBIN/pg_dump" --version | grep -oE '[0-9]+' | head -1)" ] || { echo "staging runs PostgreSQL $major; install that version" >&2; exit 2; }
key="$dest/gismate-backup.key"; [ -f "$key" ] || age-keygen -o "$key" 2>/dev/null
stamp="$(date -u +%Y%m%dT%H%M%SZ)"; out="$dest/gismate-staging-$stamp.tar.age"
echo "1/3 backing up ..." >&2
DB_URL=service=staging RECIPIENT="$(age-keygen -y "$key")" "$here/gismate-backup.sh" "$out" >/dev/null
echo "2/3 restoring into a local throwaway database ..." >&2
"$PGBIN/initdb" -D "$tmp/data" -U postgres -A trust --no-sync >/dev/null
"$PGBIN/pg_ctl" -D "$tmp/data" -l "$tmp/log" -o "-c listen_addresses='' -k $tmp -p 54329" -w start >/dev/null
local_url="postgresql:///postgres?host=$tmp&port=54329&user=postgres"
"$PSQL" "$local_url" -Xq -v ON_ERROR_STOP=1 -f "$here/supabase-shim.sql" -f "$here/hosted-shape.sql"
verified="$(TARGET_URL="$local_url" IDENTITY="$key" "$here/gismate-restore.sh" "$out")"
echo "3/3 checking relationships and files ..." >&2
orphans="$("$PSQL" "$local_url" -XAt -c "select (select count(*) from public.profiles p where not exists(select 1 from auth.users u where u.id=p.id)) + (select count(*) from public.listings l where not exists(select 1 from public.profiles p where p.id=l.owner_id)) + (select count(*) from auth.identities i where not exists(select 1 from auth.users u where u.id=i.user_id))")"
files="$("$PSQL" "$local_url" -XAt -c 'select count(*) from storage.objects')"
counts="$("$PSQL" "$local_url" -XAt -c "select 'auth.users '||(select count(*) from auth.users)||', auth.identities '||(select count(*) from auth.identities)||', profiles '||(select count(*) from public.profiles)||', listings '||(select count(*) from public.listings)")"
sum="$( (sha256sum "$out" 2>/dev/null || shasum -a 256 "$out") | cut -d' ' -f1)"
proof="$dest/gismate-staging-$stamp.proof.txt"
{ echo "GISMATE staging backup proof (no personal data)"; echo "project        $project"; echo "recovery point $stamp (UTC, backup started)"; echo "file           $(basename "$out")"
  echo "sha256         $sum"; echo "result         $verified"; echo "rows           $counts"; echo "broken links   $orphans"
  echo "stored files   $files (file contents are NOT in this backup)"; echo "tool commit    $(git -C "$here" rev-parse HEAD 2>/dev/null || echo unknown)"; } > "$proof"
cat "$proof"
[ "$orphans" = 0 ] || { echo "FAILED: broken relationships" >&2; exit 1; }
[ "$files" = 0 ] || echo "NOTE: $files stored files need their own copy; see docs/GISMATE_BACKUP_RESTORE.md" >&2
echo "Keep gismate-backup.key somewhere else than the backup. Without it the backup cannot be opened." >&2
