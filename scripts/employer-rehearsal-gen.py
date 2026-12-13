# Generates the Phase A staging rehearsal: one DO block that installs, verifies,
# rolls back, reinstalls and then raises, so PostgreSQL rolls everything back.
# Usage: python3 scripts/employer-rehearsal-gen.py [out.sql]
import re,sys,hashlib
import os
root=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
def body(path):
    s=open(root+path).read()
    s=re.sub(r'(?m)^\s*begin;\s*$','',s); s=re.sub(r'(?m)^\s*commit;\s*$','',s)
    assert not re.search(r'(?im)^\s*(begin|commit|rollback|savepoint|end)\s*;\s*$', s), path
    assert '$mig$' not in s
    return s
UP1=body('supabase/migrations/20261212120000_employer_review.sql')
UP2=body('supabase/migrations/20261212130000_employer_review_hardening.sql')
DN2=body('supabase/rollback/20261212130000_employer_review_hardening.down.sql')
DN1=body('supabase/rollback/20261212120000_employer_review.down.sql')
cat=open(root+'scripts/schema-catalog.sql').read().strip().rstrip(';').rsplit('order by',1)[0]
cat += """ union all select 'G', r.routine_schema||'.'||regexp_replace(r.specific_name,'_[0-9]+$','')||':'||r.grantee, r.privilege_type from information_schema.role_routine_grants r where r.routine_schema in ('public','private') and r.grantee in ('anon','authenticated','PUBLIC')
 union all select 'A', c.relname||':'||t.tgname, p.proname||':'||t.tgenabled::text from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid where not t.tgisinternal and t.tgrelid='auth.users'::regclass
 union all select 'X', table_schema||'.'||table_name||':'||grantee||':'||privilege_type, 'y' from information_schema.role_table_grants where table_schema in ('public','private') and grantee in ('anon','authenticated')"""
assert '$c$' not in cat
sql=f"""do $rehearsal$
declare
  r jsonb := '{{}}'::jsonb; ok boolean; n int; txt text; st text;
  adm uuid; ep uuid := gen_random_uuid(); eq uuid := gen_random_uuid(); mo uuid := gen_random_uuid(); ez uuid := gen_random_uuid();
  rid uuid; rid2 uuid; job uuid;
  pre jsonb; mid jsonb; post jsonb;
  hist_before int; hist_after int;
begin
  create temp table rehearsal_sql (name text primary key, body text not null) on commit drop;
  insert into rehearsal_sql values ('up1', $mig$ {UP1} $mig$), ('up2', $mig$ {UP2} $mig$), ('dn2', $mig$ {DN2} $mig$), ('dn1', $mig$ {DN1} $mig$);
  execute 'create temp view cat_v as ' || $c${cat}$c$;
  create temp table cat_pre on commit drop as select * from cat_v;
  select count(*) into hist_before from supabase_migrations.schema_migrations;
  if to_regclass('private.employer_requests') is not null then raise exception 'ABORT employer objects already exist'; end if;
  select count(*) into n from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal;
  if n <> 0 then raise exception 'ABORT auth.users has % triggers', n; end if;

  -- 1. Install
  execute (select body from rehearsal_sql where name='up1');
  execute (select body from rehearsal_sql where name='up2');
  r := r || jsonb_build_object('install', 'ok');
  create temp table cat_in on commit drop as select * from cat_v;

  -- 2. Verify installed state
  select count(*) into n from pg_trigger where tgrelid='auth.users'::regclass and tgname='employer_address_changed' and tgenabled='O';
  r := r || jsonb_build_object('auth_trigger_enabled_after_install', n);
  select count(*) into n from private.employer_window; r := r || jsonb_build_object('window_rows_after_install', n);
  select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
   where s.nspname in ('public','private') and (p.proname like '%employer%' or p.proname='export_my_data') and has_function_privilege('anon', p.oid, 'execute');
  r := r || jsonb_build_object('anon_executable_employer_functions', n);
  select count(*) into n from information_schema.role_routine_grants where routine_schema='private' and grantee in ('anon','authenticated','PUBLIC')
   and routine_name in ('employer_enabled','end_employer_access','check_employer_publication','employer_domain_allowed','check_employer_domain','revoke_reclassified_employers','withdraw_employer_jobs','export_my_data');
  r := r || jsonb_build_object('private_function_grants_to_clients', n);

  -- Temporary accounts, visible only inside this transaction.
  select user_id into adm from private.platform_admins limit 1;
  insert into auth.users (id, email, email_confirmed_at) values
    (ep, 'hr@rehearsal-corp.example', now()), (eq, 'hr@rehearsal-other.example', now()), (mo, 'mod@rehearsal-mod.example', now()), (ez, 'z@rehearsal-z.example', now());
  foreach txt in array array[ep::text, eq::text, mo::text, ez::text] loop
    perform set_config('request.jwt.claim.sub', txt, true); execute 'set local role authenticated';
    insert into public.profiles (id, display_name, city) values (txt::uuid, 'Rehearsal', 'Berlin');
    execute 'reset role';
  end loop;
  insert into public.moderators (user_id) values (mo);

  -- Disabled state, as an authenticated member: badge false, protected RPCs 42501.
  perform set_config('request.jwt.claim.sub', ep::text, true); execute 'set local role authenticated';
  select public.is_employer_job(gen_random_uuid()) into ok; r := r || jsonb_build_object('badge_when_closed', ok);
  st := '';
  begin perform public.request_employer_review('Rehearsal Corp','rehearsal-corp.example'); st := st||'request:allowed '; exception when insufficient_privilege then st := st||'request:42501 '; end;
  begin perform * from public.employer_requests(false); st := st||'list:allowed '; exception when insufficient_privilege then st := st||'list:42501 '; end;
  begin perform public.decide_employer(gen_random_uuid(),'approved'); st := st||'decide:allowed '; exception when insufficient_privilege then st := st||'decide:42501 '; end;
  begin perform public.submit_employer_job(gen_random_uuid(),'members','T','Berlin','D','EUR 1','onsite'); st := st||'submit:allowed '; exception when insufficient_privilege then st := st||'submit:42501 '; end;
  begin perform count(*) from private.employer_requests; st := st||'table:readable'; exception when insufficient_privilege then st := st||'table:42501'; end;
  execute 'reset role'; r := r || jsonb_build_object('closed_window_rpcs', btrim(st));

  -- Functional run with a window open ONLY inside this transaction.
  insert into private.employer_window(ends_at) values (statement_timestamp() + interval '1 hour');
  perform set_config('request.jwt.claim.sub', ep::text, true); execute 'set local role authenticated';
  rid := public.request_employer_review('Rehearsal Corp','rehearsal-corp.example');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', adm::text, true); execute 'set local role authenticated';
  perform public.decide_employer(rid,'approved');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', ep::text, true); execute 'set local role authenticated';
  job := public.submit_employer_job(rid,'members','Rehearsal vacancy','Berlin','Rehearsal only','EUR 1/hour','onsite');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', mo::text, true); execute 'set local role authenticated';
  perform public.review_student_activity(job,'approve','Rehearsal decision.');
  execute 'reset role';
  -- Isolation: another member sees the vacancy but not the request.
  perform set_config('request.jwt.claim.sub', eq::text, true); execute 'set local role authenticated';
  select count(*) into n from public.listings where id=job; r := r || jsonb_build_object('other_member_sees_approved_job', n);
  select count(*) into n from public.employer_requests(false); r := r || jsonb_build_object('other_member_sees_requests', n);
  select public.is_employer_job(job) into ok; r := r || jsonb_build_object('badge_when_granted', ok);
  execute 'reset role';
  -- Revocation by email change withdraws the vacancy.
  update auth.users set email='hr2@rehearsal-corp.example' where id=ep;
  select state into txt from private.employer_requests where request_id=rid; r := r || jsonb_build_object('state_after_email_change', txt);
  perform set_config('request.jwt.claim.sub', eq::text, true); execute 'set local role authenticated';
  select count(*) into n from public.listings where id=job; r := r || jsonb_build_object('other_member_sees_job_after_revocation', n);
  execute 'reset role';
  -- Reclassification revokes a live grant.
  perform set_config('request.jwt.claim.sub', eq::text, true); execute 'set local role authenticated';
  rid2 := public.request_employer_review('Rehearsal Other','rehearsal-other.example');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', adm::text, true); execute 'set local role authenticated';
  perform public.decide_employer(rid2,'approved');
  perform public.admin_upsert_institution_domain('Rehearsal University','DE',null,'rehearsal-other.example','staff');
  execute 'reset role';
  select state into txt from private.employer_requests where request_id=rid2; r := r || jsonb_build_object('state_after_reclassification', txt);
  delete from private.employer_window;

  -- 3. Roll back (hardening first). The employer rollback must refuse while employer data exists.
  execute (select body from rehearsal_sql where name='dn2');
  begin
    execute (select body from rehearsal_sql where name='dn1');
    r := r || jsonb_build_object('rollback_refused_with_data', false);
  exception when others then
    r := r || jsonb_build_object('rollback_refused_with_data', sqlerrm like 'Employer data exists%');
  end;
  delete from private.employer_jobs; delete from private.employer_requests;
  execute (select body from rehearsal_sql where name='dn1');
  create temp table cat_rb on commit drop as select * from cat_v;
  select count(*) into n from (
    (select t,k,v from cat_pre except select t,k,v from cat_rb)
    union all (select t,k,v from cat_rb except select t,k,v from cat_pre)) d;
  r := r || jsonb_build_object('catalogue_rows_differing_after_rollback', n);
  select jsonb_agg(t||' '||k||' = '||v order by t,k) into mid from (select t,k,v from cat_rb except select t,k,v from cat_pre) d;
  r := r || jsonb_build_object('rollback_residue', mid);
  select count(*) into n from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal;
  r := r || jsonb_build_object('auth_triggers_after_rollback', n);
  r := r || jsonb_build_object('export_fn_after_rollback', (select md5(prosrc) from pg_proc where oid='public.export_my_data()'::regprocedure));

  -- 4. Reinstall
  execute (select body from rehearsal_sql where name='up1');
  execute (select body from rehearsal_sql where name='up2');
  create temp table cat_re on commit drop as select * from cat_v;
  select count(*) into n from (
    (select t,k,v from cat_in except select t,k,v from cat_re)
    union all (select t,k,v from cat_re except select t,k,v from cat_in)) d;
  r := r || jsonb_build_object('catalogue_rows_differing_reinstall_vs_install', n);
  select count(*) into n from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal;
  r := r || jsonb_build_object('auth_triggers_after_reinstall', n);
  select count(*) into n from pg_trigger where tgrelid='auth.users'::regclass and tgname='employer_address_changed' and tgenabled='O';
  r := r || jsonb_build_object('auth_trigger_enabled_after_reinstall', n);
  select count(*) into n from private.employer_window; r := r || jsonb_build_object('window_rows_after_reinstall', n);
  -- Revocation after reinstall.
  insert into private.employer_window(ends_at) values (statement_timestamp() + interval '1 hour');
  perform set_config('request.jwt.claim.sub', ez::text, true); execute 'set local role authenticated';
  rid := public.request_employer_review('Rehearsal Z','rehearsal-z.example');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', adm::text, true); execute 'set local role authenticated';
  perform public.decide_employer(rid,'approved');
  execute 'reset role';
  update auth.users set email='z2@rehearsal-z.example' where id=ez;
  select state into txt from private.employer_requests where request_id=rid; r := r || jsonb_build_object('state_after_email_change_post_reinstall', txt);
  delete from private.employer_window;
  select count(*) into n from private.employer_window; r := r || jsonb_build_object('window_rows_at_end', n);
  select count(*) into hist_after from supabase_migrations.schema_migrations;
  r := r || jsonb_build_object('history_rows_inside_txn', jsonb_build_array(hist_before, hist_after));
  raise exception 'REHEARSAL-OK %', r::text;
exception when others then
  if sqlerrm like 'REHEARSAL-OK%' or sqlerrm like 'ABORT%' then raise; end if;
  raise exception 'REHEARSAL-ERR % % | partial: %', sqlstate, sqlerrm, r::text;
end $rehearsal$;"""
open(sys.argv[1] if len(sys.argv) > 1 else root+'.local/rehearsal.sql','w').write(sql)
print(len(sql))
