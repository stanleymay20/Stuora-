#!/usr/bin/env bash
# Restore a GISMATE backup into an EMPTY target that already has the Supabase roles and
# managed schemas (a fresh Supabase project, or an isolated local database prepared with
# scripts/backup/supabase-shim.sql). Never point this at a database holding real data.
#
#   TARGET_URL=<connection string> IDENTITY=<age identity file> scripts/backup/gismate-restore.sh <in.tar.age>
#
# Order: platform data (auth users first, because app tables reference them), then the app
# schemas, then GISMATE triggers/policies on platform tables (so no trigger fires during load),
# then the manifest check. Stops on the first error.
set -euo pipefail
: "${TARGET_URL:?TARGET_URL is required}" "${IDENTITY:?IDENTITY (age identity file) is required}"
in="${1:?usage: gismate-restore.sh <in.tar.age>}"
here="$(cd "$(dirname "$0")" && pwd)"
PG_RESTORE="${PG_RESTORE:-pg_restore}"; PSQL="${PSQL:-psql}"
umask 077
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT; trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 129' HUP
age -d -i "$IDENTITY" "$in" | tar -C "$work" -xf -
for f in app.dump platform-data.dump platform-ddl.sql manifest.tsv; do [ -s "$work/$f" ] || { echo "missing $f" >&2; exit 1; }; done

# Refuse a non-empty target: a restore must never merge into live data.
existing="$("$PSQL" "$TARGET_URL" -X -At -v ON_ERROR_STOP=1 -c "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p')")"
[ "$existing" = 0 ] || { echo "target already has $existing app tables; refusing" >&2; exit 1; }
users="$("$PSQL" "$TARGET_URL" -X -At -v ON_ERROR_STOP=1 -c "select count(*) from auth.users")"
[ "$users" = 0 ] || { echo "target auth.users is not empty; refusing" >&2; exit 1; }

"$PG_RESTORE" --exit-on-error --no-owner --data-only --single-transaction -d "$TARGET_URL" "$work/platform-data.dump"
# The target already has the public schema; skip only that entry (and its comment).
"$PG_RESTORE" -l "$work/app.dump" | grep -Ev '^[0-9]+; [0-9]+ [0-9]+ (SCHEMA|COMMENT) - (public|SCHEMA public) ' > "$work/app.list"
"$PG_RESTORE" --exit-on-error --no-owner --single-transaction -L "$work/app.list" -d "$TARGET_URL" "$work/app.dump"
"$PSQL" "$TARGET_URL" -X -q -v ON_ERROR_STOP=1 -1 -f "$work/platform-ddl.sql"

"$PSQL" "$TARGET_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$here/manifest.sql" > "$work/manifest.after"
if ! diff -u "$work/manifest.tsv" "$work/manifest.after" > "$work/manifest.diff"; then
  echo "restore verification FAILED: table contents differ" >&2; head -40 "$work/manifest.diff" >&2; exit 1
fi
echo "restore verified: $(wc -l < "$work/manifest.tsv" | tr -d ' ') tables match row counts and content hashes"
