select 'F' t, n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' k, md5(p.prosrc)||':'||p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'') v
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')
union all select 'P', schemaname||'.'||tablename||':'||policyname, md5(cmd||':'||permissive||':'||array_to_string(roles,',')||':'||coalesce(qual,'')||':'||coalesce(with_check,'')) from pg_policies where schemaname in ('public','private','storage') and (schemaname<>'storage' or policyname like 'listing_media%' or policyname like '%group%' or policyname like '%avatar%' or policyname like '%student%')
union all select 'T', c.relname||':'||t.tgname, p.proname||':'||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','private')
union all select 'I', n.nspname||'.'||c.relname, md5(pg_get_indexdef(c.oid)) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='i' and n.nspname in ('public','private')
union all select 'R', n.nspname||'.'||c.relname, c.relrowsecurity::text||c.relforcerowsecurity::text from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and n.nspname in ('public','private')
order by 1,2;
