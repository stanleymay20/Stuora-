-- Read-only before/after snapshot for the 20261213150000 staging rehearsal.
-- Returns one row of hashes and counts; no identifiers or personal data leave the database.
with cat as (
  select 'F' t, n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' k,
         md5(p.prosrc)||':'||p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'') v
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')
  union all select 'P', schemaname||'.'||tablename||':'||policyname, md5(cmd||':'||permissive||':'||array_to_string(roles,',')||':'||coalesce(qual,'')||':'||coalesce(with_check,''))
    from pg_policies where schemaname in ('public','private','storage')
  union all select 'T', n.nspname||'.'||c.relname||':'||t.tgname, p.proname||':'||t.tgenabled::text||':'||t.tgtype
    from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=c.relnamespace
   where not t.tgisinternal and n.nspname in ('public','private','auth','storage')
  union all select 'I', n.nspname||'.'||c.relname, md5(pg_get_indexdef(c.oid)) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='i' and n.nspname in ('public','private')
  union all select 'R', n.nspname||'.'||c.relname, c.relrowsecurity::text||c.relforcerowsecurity::text||':'||coalesce(c.relacl::text,'')
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p','v') and n.nspname in ('public','private')
)
select
  (select count(*) from supabase_migrations.schema_migrations) as migrations,
  (select max(version) from supabase_migrations.schema_migrations) as latest_migration,
  (select md5(string_agg(version, ',' order by version)) from supabase_migrations.schema_migrations) as migrations_md5,
  (select count(*) from cat) as catalogue_rows,
  (select md5(string_agg(t||'|'||k||'|'||v, E'\n' order by t, k, v)) from cat) as catalogue_md5,
  (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal) as auth_users_triggers,
  (select count(*) from auth.users) as accounts,
  (select md5(string_agg(id::text||coalesce(email_confirmed_at::text,''), ',' order by id)) from auth.users) as accounts_md5,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.listings) as listings,
  (select count(*) from private.platform_admins) as admins,
  (select count(*) from public.moderators) as moderators,
  (select count(*) from private.employer_window) as employer_windows,
  (select count(*) from private.service_request_windows) as service_windows,
  (select md5(coalesce(string_agg(scope||'|'||scope_key||'|'||used||'|'||window_started_at, ',' order by scope, scope_key), '')) from private.service_request_windows) as service_windows_md5,
  (select count(*) from private.listing_photo_attempt_windows) as photo_windows,
  (select md5(coalesce(string_agg(scope||'|'||scope_key||'|'||used||'|'||window_started_at, ',' order by scope, scope_key), '')) from private.listing_photo_attempt_windows) as photo_windows_md5,
  (select count(*) from private.suspended_identities) as suspended_identities,
  to_regprocedure('private.forget_account_rate_windows()') is not null as forget_fn_present,
  to_regprocedure('private.require_rate_window_parent()') is not null as guard_fn_present;
