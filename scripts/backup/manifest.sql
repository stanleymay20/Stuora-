-- Row count and content hash per backed-up table, for restore verification. Read-only.
-- Output (psql -At): schema.table|rows|md5
-- Rows are hashed as text, so the text form must not depend on the session: hosted Supabase answers
-- in UTC, a restore on a laptop in Germany in Europe/Berlin. Plain SET works inside the backup's
-- snapshot transaction and in the restore session alike. Rows are ordered bytewise (collate "C")
-- so that the databases' language settings cannot change the order either.
set timezone = 'UTC';
set datestyle = 'ISO, YMD';
set intervalstyle = 'postgres';
set extra_float_digits = 1;
set bytea_output = 'hex';
select format($q$select %L || '|' || count(*) || '|' || md5(coalesce(string_agg(t::text, E'\n' order by t::text collate "C"), '')) from %I.%I t$q$,
              n.nspname || '.' || c.relname, n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p')
  and (n.nspname in ('public', 'private')
       or (n.nspname, c.relname) in (('auth','users'), ('auth','identities'), ('auth','mfa_factors'), ('storage','buckets'), ('storage','objects')))
order by n.nspname, c.relname
\gexec
