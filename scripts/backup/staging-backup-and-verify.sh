#!/usr/bin/env bash
# For the owner: back up stuora-staging, restore it into a throwaway local database, compare
# every table, and write a proof file without personal data.
#
#   scripts/backup/staging-backup-and-verify.sh <folder for the backup> <folder for the key>
#
# Both folders must exist, differ, and lie outside any Git repository. The key folder should be on
# another medium: whoever has both can read everything.
# Needs PostgreSQL 17 (server and client), age and Python 3.
#   macOS: brew install postgresql@17 age      Ubuntu: postgresql-17, age, python3
# Asks for the connection string without showing it: Supabase > Connect > Session pooler. It is never
# printed, put on a command line or kept; a private file holds it only while the backup is read.
# Optional: STAGING_CA_FILE=<Supabase's certificate> also proves the server's identity.
# The project is fixed in staging-connection.py and here. There is no setting to change it.
set -euo pipefail
identifier=7692131729119822239   # what stuora-staging itself answers (pg_control_system)
[ $# = 2 ] || { echo "usage: staging-backup-and-verify.sh <folder for the backup> <folder for the key>" >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd -P)"; umask 077; ulimit -c 0 || true
folder() { # argument, name: prints the real path, or refuses
  local p; p="$(cd "$1" 2>/dev/null && pwd -P)" || { echo "folder not found: $2" >&2; return 2; }
  if git -C "$p" rev-parse --git-dir >/dev/null 2>&1; then echo "the $2 folder is inside a Git repository; choose another" >&2; return 2; fi
  case "$p/" in "$(cd "$here/../.." && pwd -P)/"*) echo "the $2 folder is inside this repository" >&2; return 2;; esac
  printf '%s' "$p"; }
dest="$(folder "$1" backup)" || exit 2; keys="$(folder "$2" key)" || exit 2
[ "$dest" != "$keys" ] || { echo "keep the key in another folder than the backup" >&2; exit 2; }
# Settings from the environment could silently redirect the connection.
for v in $(env | sed -nE 's/^(PG[A-Z]*)=.*/\1/p'); do [ "$v" = PGBIN ] || unset "$v"; done; unset DB_URL TARGET_URL
if [ -z "${PGBIN:-}" ]; then for d in /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin /usr/lib/postgresql/17/bin; do [ -x "$d/initdb" ] && PGBIN="$d" && break; done; fi
export PGBIN="${PGBIN:-}"
{ [ -x "$PGBIN/initdb" ] && command -v age && command -v age-keygen && command -v python3; } >/dev/null || { echo "PostgreSQL 17 (server), age and python3 are required" >&2; exit 2; }
[ "$(id -u)" != 0 ] || { echo "do not run this as root" >&2; exit 2; }
# Plain text exists only here, readable by you alone. A run that was killed or lost power could not
# clean up; its folder is removed now.
base="${TMPDIR:-/tmp}"; base="${base%/}"
for old in "$base"/gismate-plain.*; do
  [ -d "$old" ] && [ -O "$old" ] && [ ! -L "$old" ] || continue
  pid="$(cat "$old/pid" 2>/dev/null || true)"; case "$pid" in ''|*[!0-9]*) ;; *) kill -0 "$pid" 2>/dev/null && continue;; esac
  echo "removing what an interrupted run left behind" >&2; rm -rf "$old"
done
tmp="$(mktemp -d "$base/gismate-plain.XXXXXX")"; tmp="$(cd "$tmp" && pwd -P)"; echo $$ > "$tmp/pid"
child=; cleanup() { if [ -n "$child" ]; then kill "$child" 2>/dev/null || true; wait "$child" 2>/dev/null || true; fi; rm -rf "$tmp"; }
trap cleanup EXIT; trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 129' HUP
printf 'Staging connection string (input is hidden): ' >&2; IFS= read -rs address || true; echo >&2
printf '%s' "$address" | python3 -I "$here/staging-connection.py" "$tmp/service" ${STAGING_CA_FILE:+"$STAGING_CA_FILE"} || exit 2   # printf is part of bash: no process list entry
address=; unset address
key="$keys/gismate-backup.key"; [ -f "$key" ] || age-keygen -o "$key" 2>/dev/null; chmod 600 "$key"
"$here/backup-and-verify.sh" "$tmp/service" "$identifier" staging "$dest" "$key" "$tmp" & child=$!
status=0; wait "$child" || status=$?; child=
[ "$status" = 0 ] && echo "Keep the key on another medium. Without it the backup cannot be opened. Send on only the proof file." >&2
exit "$status"
