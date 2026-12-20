#!/usr/bin/env bash
# GISMATE encrypted logical backup (€0: pg_dump + age).
#
#   DB_URL=<connection string> RECIPIENT=<age public key> scripts/backup/gismate-backup.sh <out.tar.age>
#
# Produces ONE age-encrypted tar holding:
#   app.dump            public + private schemas, schema and data, WITH privileges (GRANT/REVOKE),
#                       so a restore keeps every revocation the migrations made.
#   platform-data.dump  data only: auth.users, auth.identities, auth.mfa_factors, storage.buckets,
#                       storage.objects (metadata). Supabase-managed DDL is never dumped.
#   platform-ddl.sql    GISMATE triggers on auth/storage tables and auth/storage policies (replayable).
#   manifest.tsv        rows + content hash per table, for restore verification.
# Plaintext exists only in a private temp directory (umask 077) that is removed on exit.
# NOT included: Storage file contents (photos, group files): see docs/GISMATE_BACKUP_RESTORE.md.
set -euo pipefail
: "${DB_URL:?DB_URL is required}" "${RECIPIENT:?RECIPIENT (age public key) is required}"
out="${1:?usage: gismate-backup.sh <out.tar.age>}"
here="$(cd "$(dirname "$0")" && pwd)"
PG_DUMP="${PG_DUMP:-pg_dump}"; PSQL="${PSQL:-psql}"
case "$RECIPIENT" in age1*) ;; *) echo "RECIPIENT must be an age public key (age1…)" >&2; exit 2 ;; esac
umask 077
work="$(mktemp -d)"
snapshot_pid=
cleanup() {
  # If an exporter is still running, terminate it (also releases its transaction).
  if [ -n "$snapshot_pid" ]; then
    kill "$snapshot_pid" 2>/dev/null || true
    wait "$snapshot_pid" 2>/dev/null || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# All four components must describe the same MVCC snapshot. Keep the exporting
# transaction open until the two independent pg_dump sessions and both SQL readers
# have finished. Fail closed if a snapshot cannot be obtained or imported.
# Named pipes in the private folder, not a coprocess: the bash 3.2 of macOS has none.
mkfifo "$work/in" "$work/out"
trap '' PIPE   # a refused connection must reach the message below, not end the script silently
"$PSQL" "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 < "$work/in" > "$work/out" &
snapshot_pid=$!
exec 8> "$work/in" 9< "$work/out"
printf '%s\n' 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;' \
  'SELECT pg_export_snapshot();' >&8 || { echo "could not export database snapshot" >&2; exit 1; }
if ! IFS= read -r -t 60 snapshot <&9 || ! [[ "$snapshot" =~ ^[0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9]+$ ]]; then
  echo "could not export database snapshot" >&2
  exit 1
fi

"$PG_DUMP" "$DB_URL" --snapshot="$snapshot" --format=custom --no-owner --schema=public --schema=private --file "$work/app.dump"
"$PG_DUMP" "$DB_URL" --snapshot="$snapshot" --format=custom --no-owner --data-only \
  --table=auth.users --table=auth.identities --table=auth.mfa_factors \
  --table=storage.buckets --table=storage.objects --file "$work/platform-data.dump"
read_snapshot() {
  # Repeated -c/-f commands share one psql connection and transaction. The
  # validated snapshot ID has only hexadecimal digits, decimal digits and '-'.
  "$PSQL" "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 \
    -c 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' \
    -c "SET TRANSACTION SNAPSHOT '$snapshot'" -f "$1" -c 'COMMIT'
}
read_snapshot "$here/platform-ddl.sql" > "$work/platform-ddl.sql"
read_snapshot "$here/manifest.sql" > "$work/manifest.tsv"
printf '%s\n' 'ROLLBACK;' '\q' >&8
exec 8>&- 9<&-
wait "$snapshot_pid"
snapshot_pid=
[ -s "$work/manifest.tsv" ] || { echo "manifest is empty" >&2; exit 1; }
tar -C "$work" -cf - app.dump platform-data.dump platform-ddl.sql manifest.tsv | age -r "$RECIPIENT" -o "$out"
echo "backup: $(wc -c < "$out" | tr -d ' ') bytes, $(wc -l < "$work/manifest.tsv" | tr -d ' ') tables"
