#!/usr/bin/env bash
# Throwaway PostgreSQL cluster that models Supabase's role split (local only, Unix socket, deleted on exit):
#   supabase_admin  superuser, bootstrap only
#   postgres        NOT a superuser; owns public/private and runs every migration (as on hosted Supabase)
#   supabase_auth_admin owns auth.users and performs user deletion (as GoTrue does)
#   service_role / authenticated  call the RPCs (as Edge Functions / clients do)
# Source this file; it defines start_cluster, sql_as <role> [psql args], and cleans up on exit.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; repo="$(cd "$here/../.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
as_os() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
root="$(mktemp -d)"; chmod 755 "$root"; [ "$(id -u)" = 0 ] && chown postgres "$root"
stop_cluster() { as_os "$PGBIN/pg_ctl" -D "$root/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap stop_cluster EXIT
port=$((20000 + RANDOM % 20000))
export PGOPTIONS="-c client_min_messages=warning"
sql_as() { local role="$1"; shift; psql "postgresql:///gismate?host=$root&port=$port&user=$role" -X -q -v ON_ERROR_STOP=1 "$@"; }
start_cluster() {
  as_os "$PGBIN/initdb" -D "$root/data" -U supabase_admin -A trust --no-sync >/dev/null
  as_os "$PGBIN/pg_ctl" -D "$root/data" -l "$root/log" -o "-c listen_addresses='' -k $root -p $port -c fsync=off" -w start >/dev/null
  psql "postgresql:///postgres?host=$root&port=$port&user=supabase_admin" -X -q -v ON_ERROR_STOP=1 <<'SQL'
create role postgres login createrole noinherit;
create database gismate owner postgres;
SQL
  sql_as supabase_admin -f "$repo/scripts/backup/supabase-shim.sql"
  sql_as supabase_admin <<'SQL'
alter role anon nologin; alter role authenticated login; alter role service_role login bypassrls; alter role supabase_auth_admin login;
grant anon, authenticated, service_role to postgres;
alter schema auth owner to supabase_auth_admin;
alter table auth.users owner to supabase_auth_admin;
alter function auth.uid() owner to supabase_auth_admin;
-- Hosted Supabase grants the migration role these on Auth (TRIGGER lets it add, but not drop, triggers).
grant usage on schema auth to postgres, service_role;
grant select, insert, update, delete, references, trigger on auth.users to postgres;
grant all on schema public to postgres; alter schema public owner to postgres;
alter schema storage owner to postgres; alter table storage.objects owner to postgres; alter table storage.buckets owner to postgres;
alter function storage.foldername(text) owner to postgres; alter function storage.filename(text) owner to postgres;
SQL
  local f
  for f in "$repo"/supabase/migrations/*.sql; do
    [ -n "${SKIP_MIGRATION:-}" ] && [ "$(basename "$f")" = "$SKIP_MIGRATION" ] && continue   # model a project without it
    case "$(basename "$f")" in *_enable_pg_net.sql) sql_as supabase_admin -f "$f" >/dev/null;;   # extension: platform role
      *) sql_as postgres -f "$f" >/dev/null || { echo "MIGRATION FAILED as postgres: $(basename "$f")" >&2; return 1; };; esac
  done
}
