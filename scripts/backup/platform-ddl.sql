-- Emits replayable SQL for GISMATE objects that live on Supabase-managed tables
-- (auth.*, storage.*) and are therefore NOT in a public/private schema dump:
-- triggers whose function is ours (public/private) and every policy on auth/storage.
-- Run with: psql -X -At -v ON_ERROR_STOP=1 -f platform-ddl.sql   (read-only).
select format('drop trigger if exists %I on %I.%I;', t.tgname, n.nspname, c.relname) || E'\n'
    || pg_get_triggerdef(t.oid) || ';'
    || case t.tgenabled when 'D' then format(E'\nalter table %I.%I disable trigger %I;', n.nspname, c.relname, t.tgname)
                        when 'R' then format(E'\nalter table %I.%I enable replica trigger %I;', n.nspname, c.relname, t.tgname)
                        when 'A' then format(E'\nalter table %I.%I enable always trigger %I;', n.nspname, c.relname, t.tgname)
                        else '' end
from pg_trigger t
join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
where not t.tgisinternal and n.nspname in ('auth', 'storage') and pn.nspname in ('public', 'private')
union all
select format('drop policy if exists %I on %I.%I;', policyname, schemaname, tablename) || E'\n'
    || format('create policy %I on %I.%I as %s for %s to %s', policyname, schemaname, tablename, permissive, cmd,
              (select string_agg(case when r = 'public' then 'public' else quote_ident(r) end, ', ' order by r) from unnest(roles) r))
    || coalesce(' using (' || qual || ')', '') || coalesce(' with check (' || with_check || ')', '') || ';'
from pg_policies where schemaname in ('auth', 'storage')
order by 1;
