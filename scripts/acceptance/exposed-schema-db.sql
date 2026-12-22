-- Database half of the exposed-schema check. Read-only, no personal data. Save the single JSON value
-- as a file and pass it to exposed-schema-probe.mjs as STAGING_DB_EVIDENCE (valid for 24 hours).
-- Run it once before and once after the visibility migration; the probe expects a different list each time.
select json_build_object(
  'captured_at', now(),
  -- Which database answered: fixed when the project is created, so evidence from another project is refused.
  'system_identifier', (select system_identifier::text from pg_control_system()),
  -- Whether 20261219060000 is active, read from the rule itself and not from a migration list.
  'fast_rules_active', (select coalesce(bool_or(qual like '%unconfirmed_listing_owner_ids%' or qual like '%confirmed_member_ids%'), false) from pg_policies where schemaname = 'public' and tablename = 'listings'),
  'extensions', (select json_agg(extname order by extname) from pg_extension),
  'graphql_functions', coalesce((select json_agg(json_build_object('signature', n.nspname || '.' || p.proname, 'placeholder', p.prosrc like '%pg_graphql extension is not enabled.%' and p.prosrc !~* 'graphql\.resolve'))
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('graphql', 'graphql_public')), '[]'::json),
  'anon_private_usage', has_schema_privilege('anon', 'private', 'usage'),
  'anon_public_functions', (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')),
  'private_callable', (select json_agg(json_build_object('name', p.proname, 'args', coalesce(p.proargnames[1:p.pronargs], '{}')) order by p.proname)
     from pg_proc p where p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')),
  'public_views', (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('v', 'm'))
) as evidence
