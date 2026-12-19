-- Row count and content hash per backed-up table, for restore verification. Read-only.
-- Output (psql -At): schema.table|rows|md5
select format($q$select %L || '|' || count(*) || '|' || md5(coalesce(string_agg(t::text, E'\n' order by t::text), '')) from %I.%I t$q$,
              n.nspname || '.' || c.relname, n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p')
  and (n.nspname in ('public', 'private')
       or (n.nspname, c.relname) in (('auth','users'), ('auth','identities'), ('auth','mfa_factors'), ('storage','buckets'), ('storage','objects')))
order by n.nspname, c.relname
\gexec
