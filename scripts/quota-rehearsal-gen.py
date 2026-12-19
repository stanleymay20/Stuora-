# Generates the rollback-only staging rehearsal for 20261213150000_forget_deleted_rate_windows:
# ONE DO block that installs, verifies, rolls back, reinstalls, re-applies and then RAISES, so
# PostgreSQL rolls everything back (a commit is impossible). Temporary accounts and listings exist
# only inside that transaction. Results come back in the exception text.
# Usage: python3 scripts/quota-rehearsal-gen.py [out.sql]
import os, re, sys, hashlib
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
MIG = 'supabase/migrations/20261213150000_forget_deleted_rate_windows.sql'
DOWN = 'supabase/rollback/20261213150000_forget_deleted_rate_windows.down.sql'
EXPECTED = {MIG: 'cc9ee4b6d40dd8ef01e4df54c7868009c2f1fab2ab8f18a65bd89a645f943ca9',
            DOWN: '61f199ea59c468fd6dc8a77566f4edf1efbe8b64c2f0fc59328457732c9f9219'}
def body(path):
    raw = open(root + path, 'rb').read()
    assert hashlib.sha256(raw).hexdigest() == EXPECTED[path], 'checksum mismatch: ' + path
    s = raw.decode()
    s = re.sub(r'(?m)^\s*begin;\s*$', '', s); s = re.sub(r'(?m)^\s*commit;\s*$', '', s)
    assert not re.search(r'(?im)^\s*(begin|commit|rollback|savepoint|end)\s*;\s*$', s), path
    assert '$mig$' not in s
    return s
UP, DN = body(MIG), body(DOWN)
CAT = """select 'F' t, n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' k,
         md5(p.prosrc)||':'||p.prosecdef::text||':'||coalesce(array_to_string(p.proconfig,','),'')||':'||coalesce(p.proacl::text,'') v
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')
  union all select 'P', schemaname||'.'||tablename||':'||policyname, md5(cmd||':'||permissive||':'||array_to_string(roles,',')||':'||coalesce(qual,'')||':'||coalesce(with_check,''))
    from pg_policies where schemaname in ('public','private','storage')
  union all select 'T', n.nspname||'.'||c.relname||':'||t.tgname, p.proname||':'||t.tgenabled::text||':'||t.tgtype
    from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=c.relnamespace
   where not t.tgisinternal and n.nspname in ('public','private','auth','storage')
  union all select 'I', n.nspname||'.'||c.relname, md5(pg_get_indexdef(c.oid)) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='i' and n.nspname in ('public','private')
  union all select 'R', n.nspname||'.'||c.relname, c.relrowsecurity::text||c.relforcerowsecurity::text||':'||coalesce(c.relacl::text,'')
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p','v') and n.nspname in ('public','private')"""
assert '$c$' not in CAT
sql = f"""do $rehearsal$
declare
  r jsonb := '{{}}'::jsonb; n int; ok boolean; st text; txt text; plat_before text; plat_after text;
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  la uuid := gen_random_uuid(); lb uuid := gen_random_uuid();
begin
  perform set_config('lock_timeout', '5s', true);
  -- Preconditions: nothing of this migration exists yet; the employer window is closed.
  if to_regprocedure('private.forget_account_rate_windows()') is not null or to_regprocedure('private.require_rate_window_parent()') is not null
    then raise exception 'ABORT migration objects already present'; end if;
  if (select string_agg(tgname, ',' order by tgname) from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal) is distinct from 'employer_address_changed'
    then raise exception 'ABORT unexpected auth.users triggers'; end if;
  if exists (select 1 from private.employer_window) then raise exception 'ABORT employer window is open'; end if;
  create temp table rehearsal_sql (name text primary key, body text not null) on commit drop;
  insert into rehearsal_sql values ('up', $mig$ {UP} $mig$), ('dn', $mig$ {DN} $mig$);
  execute 'create temp view cat_v as ' || $c${CAT}$c$;
  create temp table cat_pre on commit drop as select * from cat_v;

  -- 1. Install
  execute (select body from rehearsal_sql where name='up');
  create temp table cat_in on commit drop as select * from cat_v;
  r := r || jsonb_build_object('install','ok',
    'triggers_enabled', (select string_agg(c.relname||'.'||t.tgname, ',' order by t.tgname) from pg_trigger t join pg_class c on c.oid=t.tgrelid
       where t.tgname in ('account_rate_windows_forgotten','listing_rate_windows_forgotten','service_window_parent_required','photo_window_parent_required') and t.tgenabled='O'),
    'client_execute_grants', (select count(*) from (values ('anon'),('authenticated'),('service_role')) v(role)
       cross join (values ('private.forget_account_rate_windows()'),('private.forget_listing_rate_windows()'),('private.require_rate_window_parent()')) f(fn)
       where has_function_privilege(v.role, f.fn::regprocedure, 'execute')),
    'definer_functions_with_empty_search_path', (select count(*) from pg_proc where proname in ('forget_account_rate_windows','forget_listing_rate_windows','require_rate_window_parent')
       and prosecdef and proconfig @> array['search_path=""']),
    'catalogue_rows_added', (select count(*) from (select * from cat_in except select * from cat_pre) d),
    'catalogue_rows_removed', (select count(*) from (select * from cat_pre except select * from cat_in) d));

  -- Temporary accounts and listings, visible only inside this transaction.
  insert into auth.users (id, email, email_confirmed_at) values
    (a, 'quota-a@rehearsal.example', now()), (b, 'quota-b@rehearsal.example', now()), (c, 'quota-c@rehearsal.example', now());
  foreach txt in array array[a::text, b::text, c::text] loop
    perform set_config('request.jwt.claim.sub', txt, true); execute 'set local role authenticated';
    insert into public.profiles (id, display_name, city) values (txt::uuid, 'Rehearsal', 'Berlin');
    execute 'reset role';
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);   -- no session user: platform-side insert, as in the local harness
  insert into public.listings (id, owner_id, kind, status, title, city, price_cents) values
    (la, a, 'marketplace', 'active', 'Rehearsal item A', 'Berlin', 100), (lb, b, 'marketplace', 'active', 'Rehearsal item B', 'Berlin', 100);
  insert into public.marketplace_details (listing_id) values (la), (lb);

  -- 2. Legitimate quotas, as the Edge Functions call them (service_role).
  select string_agg(scope||'='||used, ',' order by scope) into plat_before from private.service_request_windows where scope_key='all';
  execute 'set local role service_role';
  st := '';
  for i in 1..6 loop st := st || case when public.consume_ai_request(a) then 't' else 'f' end; end loop;
  r := r || jsonb_build_object('ai_requests_1_to_6', st);
  r := r || jsonb_build_object('ext_ok', public.consume_external_data_request(a), 'delete_attempt_ok', public.consume_account_deletion_attempt(a),
    'photo_ok', public.consume_listing_photo_attempt(a, la), 'b_ai_ok', public.consume_ai_request(b), 'b_photo_ok', public.consume_listing_photo_attempt(b, lb));
  execute 'reset role';
  r := r || jsonb_build_object('a_windows', (select count(*) from private.service_request_windows where scope_key=a::text) + (select count(*) from private.listing_photo_attempt_windows where scope_key=a::text),
    'a_listing_windows', (select count(*) from private.listing_photo_attempt_windows where scope_key=la::text));

  -- 3. Account deletion removes exactly a's windows (and its listing's), nothing else.
  select string_agg(scope||'='||used, ',' order by scope) into plat_after from private.service_request_windows where scope_key='all';
  delete from auth.users where id=a;
  r := r || jsonb_build_object('after_delete_a_windows', (select count(*) from private.service_request_windows where scope_key=a::text) + (select count(*) from private.listing_photo_attempt_windows where scope_key in (a::text, la::text)),
    'after_delete_b_windows', (select count(*) from private.service_request_windows where scope_key=b::text) + (select count(*) from private.listing_photo_attempt_windows where scope_key in (b::text, lb::text)),
    'platform_rows_unchanged_by_deletion', (select string_agg(scope||'='||used, ',' order by scope) from private.service_request_windows where scope_key='all') is not distinct from plat_after,
    'platform_rows_charged_by_rehearsal', plat_before is distinct from plat_after);

  -- 4. Late writes for the deleted account are refused and write nothing.
  st := '';
  execute 'set local role service_role';
  begin perform public.consume_account_deletion_attempt(a); st := st||'delete_attempt:allowed '; exception when insufficient_privilege then st := st||'delete_attempt:42501 '; end;
  st := st || 'ai:' || public.consume_ai_request(a)::text || ' ext:' || public.consume_external_data_request(a)::text || ' photo:' || public.consume_listing_photo_attempt(a, la)::text || ' ';
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', a::text, true); execute 'set local role authenticated';
  begin perform public.export_my_data(); st := st||'export:allowed'; exception when insufficient_privilege then st := st||'export:42501'; when others then st := st||'export:'||sqlstate; end;
  execute 'reset role';
  begin perform private.bump_listing_photo_attempt('listing_hour', la::text, 5, interval '1 hour'); st := st||' listing_bump:allowed'; exception when insufficient_privilege then st := st||' listing_bump:42501'; end;
  r := r || jsonb_build_object('late_writes', btrim(st),
    'late_rows', (select count(*) from private.service_request_windows where scope_key=a::text) + (select count(*) from private.listing_photo_attempt_windows where scope_key in (a::text, la::text)));

  -- 5. Listing deletion removes only that listing's window.
  delete from public.listings where id=lb;
  r := r || jsonb_build_object('after_listing_delete_lb_windows', (select count(*) from private.listing_photo_attempt_windows where scope_key=lb::text),
    'b_account_windows_kept', (select count(*) from private.service_request_windows where scope_key=b::text) + (select count(*) from private.listing_photo_attempt_windows where scope_key=b::text));

  -- 6. Roll back. Only the auth.users trigger (kept as a no-op: Supabase lets the migration role add, not drop, it) may remain.
  execute (select body from rehearsal_sql where name='dn');
  create temp table cat_rb on commit drop as select * from cat_v;
  r := r || jsonb_build_object('after_rollback_extra', (select jsonb_agg(t||' '||k order by t, k) from (select * from cat_rb except select * from cat_pre) d),
    'after_rollback_missing', (select jsonb_agg(t||' '||k order by t, k) from (select * from cat_pre except select * from cat_rb) d));
  execute 'set local role service_role';
  begin perform public.consume_account_deletion_attempt(a); r := r || jsonb_build_object('rolled_back_guard', 'off'); exception when insufficient_privilege then r := r || jsonb_build_object('rolled_back_guard', 'still on'); end;
  execute 'reset role';

  -- 7. Reinstall over the retained auth trigger, then re-apply (idempotency).
  delete from private.service_request_windows where scope_key=a::text;   -- the late write accepted while rolled back
  execute (select body from rehearsal_sql where name='up');
  create temp table cat_re on commit drop as select * from cat_v;
  r := r || jsonb_build_object('reinstall_equals_install', not exists (select * from cat_re except select * from cat_in) and not exists (select * from cat_in except select * from cat_re));
  execute (select body from rehearsal_sql where name='up');
  r := r || jsonb_build_object('reapply_ok', true,
    'trigger_copies', (select count(*) from pg_trigger where tgname in ('account_rate_windows_forgotten','listing_rate_windows_forgotten','service_window_parent_required','photo_window_parent_required')));
  execute 'set local role service_role'; perform public.consume_ai_request(c); execute 'reset role';
  delete from auth.users where id=c;
  r := r || jsonb_build_object('reinstalled_cleanup_rows', (select count(*) from private.service_request_windows where scope_key=c::text),
    'history_rows_inside_txn', (select count(*) from supabase_migrations.schema_migrations));
  raise exception 'REHEARSAL-OK %', r::text;
exception when others then
  if sqlerrm like 'REHEARSAL-OK%' or sqlerrm like 'ABORT%' then raise; end if;
  raise exception 'REHEARSAL-ERR % % | partial: %', sqlstate, sqlerrm, r::text;
end $rehearsal$;"""
out = sys.argv[1] if len(sys.argv) > 1 else root + '.local/quota-rehearsal.sql'
open(out, 'w').write(sql)
print(len(sql), hashlib.sha256(sql.encode()).hexdigest())
