# Generates the staging rehearsal for 20261213010000_employer_shutdown: one DO
# block that installs, verifies, rolls back, reinstalls and then RAISES, so
# PostgreSQL rolls everything back. Requires the Phase B employer migrations.
# Usage: python3 scripts/employer-shutdown-rehearsal-gen.py [out.sql]
import os, re, sys
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
def body(path):
    s = open(root + path).read()
    s = re.sub(r'(?m)^\s*begin;\s*$', '', s); s = re.sub(r'(?m)^\s*commit;\s*$', '', s)
    assert not re.search(r'(?im)^\s*(begin|commit|rollback|savepoint|end)\s*;\s*$', s), path
    assert '$mig$' not in s
    return s
UP = body('supabase/migrations/20261213010000_employer_shutdown.sql')
DN = body('supabase/rollback/20261213010000_employer_shutdown.down.sql')
sql = f"""do $rehearsal$
declare
  r jsonb := '{{}}'::jsonb; n int; ok boolean; st text;
  adm uuid; ep uuid := gen_random_uuid(); eq uuid := gen_random_uuid(); mo uuid := gen_random_uuid(); ap uuid := gen_random_uuid();
  rid uuid; job uuid; mjob uuid; before_row jsonb; after_row jsonb;
begin
  if to_regclass('private.employer_requests') is null then raise exception 'ABORT employer migrations absent'; end if;
  if to_regprocedure('private.employer_listing_hidden(uuid)') is not null then raise exception 'ABORT shutdown already installed'; end if;
  if exists (select 1 from private.employer_window) then raise exception 'ABORT employer window is open'; end if;
  create temp table rehearsal_sql (name text primary key, body text not null) on commit drop;
  insert into rehearsal_sql values ('up', $mig$ {UP} $mig$), ('dn', $mig$ {DN} $mig$);

  execute (select body from rehearsal_sql where name='up');
  r := r || jsonb_build_object('install', 'ok',
    'policy', (select count(*) from pg_policies where tablename='listings' and policyname='a_employer_shutdown' and permissive='RESTRICTIVE'),
    'triggers_enabled', (select count(*) from pg_trigger where tgname='c_employer_shutdown' and tgenabled='O'),
    'anon_can_execute_helper', has_function_privilege('anon','private.employer_listing_hidden(uuid)','execute'));

  -- Temporary accounts and data, visible only inside this transaction.
  select user_id into adm from private.platform_admins limit 1;
  insert into auth.users (id, email, email_confirmed_at) values
    (ep, 'hr@shutdown-corp.example', now()), (eq, 'member@shutdown-q.example', now()),
    (mo, 'mod@shutdown-mod.example', now()), (ap, 'member@shutdown-ap.example', now());
  foreach st in array array[ep::text, eq::text, mo::text, ap::text] loop
    perform set_config('request.jwt.claim.sub', st, true); execute 'set local role authenticated';
    insert into public.profiles (id, display_name, city) values (st::uuid, 'Rehearsal', 'Berlin');
    execute 'reset role';
  end loop;
  insert into public.moderators (user_id) values (mo);
  insert into private.employer_window(ends_at) values (statement_timestamp() + interval '1 hour');
  perform set_config('request.jwt.claim.sub', ep::text, true); execute 'set local role authenticated';
  rid := public.request_employer_review('Shutdown Corp','shutdown-corp.example');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', adm::text, true); execute 'set local role authenticated';
  perform public.decide_employer(rid,'approved');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', ep::text, true); execute 'set local role authenticated';
  job := public.submit_employer_job(rid,'members','Rehearsal vacancy','Berlin','Rehearsal only','EUR 1/hour','onsite');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', eq::text, true); execute 'set local role authenticated';
  mjob := public.publish_student_activity_for_audience('members','job','Rehearsal member job','Berlin','',
    '{{"company_name":"Cafe","compensation_text":"EUR 1/h","workplace_mode":"onsite"}}'::jsonb);
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', mo::text, true); execute 'set local role authenticated';
  perform public.review_student_activity(job,'approve','Rehearsal decision.');
  perform public.review_student_activity(mjob,'approve','Rehearsal decision.');
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', eq::text, true); execute 'set local role authenticated';
  perform public.student_activity_response(job,'apply','Before shutdown.');
  select count(*) into n from public.listings where id=job; r := r || jsonb_build_object('open_other_member_sees_employer_job', n);
  execute 'reset role';
  select to_jsonb(l) || jsonb_build_object('apps',(select count(*) from public.job_applications a where a.job_listing_id=l.id)) into before_row from public.listings l where l.id=job;

  -- Emergency shutdown.
  delete from private.employer_window;
  perform set_config('request.jwt.claim.sub', eq::text, true); execute 'set local role authenticated';
  select count(*) into n from public.listings where id=job; r := r || jsonb_build_object('closed_other_member_sees_employer_job', n);
  select count(*) into n from public.job_details where listing_id=job; r := r || jsonb_build_object('closed_other_member_sees_job_details', n);
  select count(*) into n from public.listings where id=mjob; r := r || jsonb_build_object('closed_member_job_visible', n);
  select count(*) into n from public.job_applications where job_listing_id=job; r := r || jsonb_build_object('closed_applicant_keeps_application', n);
  select public.is_employer_job(job) into ok; r := r || jsonb_build_object('closed_badge', ok);
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', ep::text, true); execute 'set local role authenticated';
  select count(*) into n from public.listings where id=job; r := r || jsonb_build_object('closed_owner_sees_own_job', n);
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', ap::text, true); execute 'set local role authenticated';
  st := '';
  begin perform public.student_activity_response(job,'apply','After shutdown.'); st := st||'apply:allowed '; exception when insufficient_privilege then st := st||'apply:42501 '; end;
  begin perform public.start_listing_conversation(job); st := st||'conversation:allowed'; exception when others then st := st||'conversation:refused('||sqlstate||')'; end;
  perform public.student_activity_response(mjob,'apply','Member job still open.');
  st := st||' member_job_apply:ok';
  execute 'reset role';
  r := r || jsonb_build_object('closed_new_engagement', btrim(st));
  begin
    insert into public.conversations(creator_id,title,listing_id) values (ap,'x',job);
    r := r || jsonb_build_object('closed_privileged_conversation_insert', 'allowed');
  exception when insufficient_privilege then r := r || jsonb_build_object('closed_privileged_conversation_insert', '42501'); end;
  select to_jsonb(l) || jsonb_build_object('apps',(select count(*) from public.job_applications a where a.job_listing_id=l.id)) into after_row from public.listings l where l.id=job;
  r := r || jsonb_build_object('closed_listing_row_unchanged', after_row = before_row);

  -- Reopen restores visibility.
  insert into private.employer_window(ends_at) values (statement_timestamp() + interval '1 hour');
  perform set_config('request.jwt.claim.sub', eq::text, true); execute 'set local role authenticated';
  select count(*) into n from public.listings where id=job; r := r || jsonb_build_object('reopened_other_member_sees_employer_job', n);
  execute 'reset role';
  delete from private.employer_window;

  -- Rollback, then reinstall.
  execute (select body from rehearsal_sql where name='dn');
  r := r || jsonb_build_object('after_rollback_policy', (select count(*) from pg_policies where policyname='a_employer_shutdown'),
    'after_rollback_triggers', (select count(*) from pg_trigger where tgname='c_employer_shutdown'),
    'after_rollback_helper', to_regprocedure('private.employer_listing_hidden(uuid)') is not null);
  execute (select body from rehearsal_sql where name='up');
  perform set_config('request.jwt.claim.sub', eq::text, true); execute 'set local role authenticated';
  select count(*) into n from public.listings where id=job; r := r || jsonb_build_object('reinstalled_closed_other_member_sees_employer_job', n);
  execute 'reset role';
  r := r || jsonb_build_object('window_rows_at_end', (select count(*) from private.employer_window),
    'history_rows_inside_txn', (select count(*) from supabase_migrations.schema_migrations));
  raise exception 'REHEARSAL-OK %', r::text;
exception when others then
  if sqlerrm like 'REHEARSAL-OK%' or sqlerrm like 'ABORT%' then raise; end if;
  raise exception 'REHEARSAL-ERR % % | partial: %', sqlstate, sqlerrm, r::text;
end $rehearsal$;"""
out = sys.argv[1] if len(sys.argv) > 1 else root + '.local/shutdown-rehearsal.sql'
open(out, 'w').write(sql); print(len(sql))
