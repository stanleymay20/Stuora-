-- Security-relevant catalogue state compared before backup and after restore.
-- F functions (body, security definer, config) + ACL; P policies; T user triggers incl. auth/storage;
-- R RLS flags; G table ACLs; S schema ACLs; D default ACLs. Read-only.
-- ACLs are compared as EFFECTIVE privileges: a NULL ACL is expanded with acldefault, so an
-- explicit owner-only ACL and the default compare equal, while a lost REVOKE does not.
select 'F' t, n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' k,
       md5(p.prosrc)||':'||p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||array_to_string(array(select x::text from unnest(coalesce(p.proacl, acldefault('f', p.proowner))) x order by 1),',') v
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')
union all select 'P', schemaname||'.'||tablename||':'||policyname,
       md5(cmd||':'||permissive||':'||array_to_string(roles,',')||':'||coalesce(qual,'')||':'||coalesce(with_check,'')) from pg_policies where schemaname in ('public','private','storage','auth')
union all select 'T', n.nspname||'.'||c.relname||':'||t.tgname, md5(pg_get_triggerdef(t.oid))||':'||t.tgenabled::text
  from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
  where not t.tgisinternal and n.nspname in ('public','private','auth','storage')
union all select 'R', n.nspname||'.'||c.relname, c.relrowsecurity::text||c.relforcerowsecurity::text
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p') and n.nspname in ('public','private')
union all select 'G', n.nspname||'.'||c.relname, array_to_string(array(select x::text from unnest(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) x order by 1),',')
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p','v','m','S') and n.nspname in ('public','private')
union all select 'S', nspname, array_to_string(array(select x::text from unnest(coalesce(nspacl, acldefault('n', nspowner))) x order by 1),',')
  from pg_namespace where nspname in ('public','private')
union all select 'D', coalesce(n.nspname,'*')||':'||d.defaclobjtype::text, array_to_string(array(select x::text from unnest(d.defaclacl) x order by 1),',')
  from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace where n.nspname in ('public','private')
order by 1,2;
