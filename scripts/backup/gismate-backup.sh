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
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT

"$PG_DUMP" "$DB_URL" --format=custom --no-owner --schema=public --schema=private --file "$work/app.dump"
"$PG_DUMP" "$DB_URL" --format=custom --no-owner --data-only \
  --table=auth.users --table=auth.identities --table=auth.mfa_factors \
  --table=storage.buckets --table=storage.objects --file "$work/platform-data.dump"
"$PSQL" "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$here/platform-ddl.sql" > "$work/platform-ddl.sql"
"$PSQL" "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$here/manifest.sql" > "$work/manifest.tsv"
[ -s "$work/manifest.tsv" ] || { echo "manifest is empty" >&2; exit 1; }
tar -C "$work" -cf - app.dump platform-data.dump platform-ddl.sql manifest.tsv | age -r "$RECIPIENT" -o "$out"
echo "backup: $(stat -c %s "$out") bytes, $(wc -l < "$work/manifest.tsv") tables"
