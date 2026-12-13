#!/usr/bin/env bash
# Local rehearsal of a QA run cleanup package (PG16, Supabase role split): creates the run's accounts
# and records exactly as on staging, runs the cleanup SQL byte for byte, then the residue check.
# Reads .local/qa-*-p3a1213.sql (hashes and UUIDs only); never reads or prints passwords.
source /home/claude/stuora-/tests/concurrency/cluster.sh
start_cluster 2>/dev/null
L=/home/claude/stuora-/.local
sql_as supabase_admin <<'SQL' >/dev/null
alter table auth.users add column if not exists instance_id uuid, add column if not exists aud text, add column if not exists role text,
  add column if not exists encrypted_password text, add column if not exists raw_app_meta_data jsonb, add column if not exists raw_user_meta_data jsonb,
  add column if not exists created_at timestamptz, add column if not exists updated_at timestamptz, add column if not exists confirmation_token text,
  add column if not exists recovery_token text, add column if not exists email_change_token_new text, add column if not exists email_change text,
  add column if not exists email_change_token_current text, add column if not exists reauthentication_token text, add column if not exists phone_change text,
  add column if not exists phone_change_token text;
create table auth.identities (id uuid primary key, user_id uuid references auth.users(id) on delete cascade, provider_id text, provider text,
  identity_data jsonb, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);
alter table auth.identities owner to supabase_auth_admin; grant select, insert, delete on auth.identities to postgres;
create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key);
-- an unrelated real account and its group, which must survive
insert into auth.users(id, email, email_confirmed_at) values ('11111111-1111-4111-8111-111111111111', 'real@example.invalid', now());
insert into public.profiles(id, display_name, city) values ('11111111-1111-4111-8111-111111111111', 'Real', 'Berlin');
SQL
sql_as postgres -At -f $L/qa-accounts-p3a1213.sql | tail -1 | sed 's/^/created: /'
A=0f74ad15-03b7-44a6-a067-11461391d8e3
sql_as postgres -At <<SQL | sed 's/^/A2: /'
set request.jwt.claim.sub = '$A'; set role authenticated;
select public.save_student_listing_for_audience('members','marketplace','QA test – p3a1213 desk lamp','Temporary QA','Berlin',1000,null,null,null,'good');
select public.publish_student_activity_for_audience('members','job','QA test – p3a1213 job','Berlin','Temporary QA','{"company_name":"QA Test Company p3a1213","compensation_text":"Test only","workplace_mode":"onsite"}');
select public.create_student_group_for_audience('members','QA test – p3a1213 group','Temporary QA','Berlin','Other');
select public.export_my_data() is not null;
reset role;
set role service_role; select public.consume_ai_request('$A'); reset role;
SQL
sql_as supabase_admin -At -c "select 'before: qa_users='||(select count(*) from auth.users where raw_user_meta_data->>'qa_run'='p3a1213')||' listings='||(select count(*) from public.listings)||' groups='||(select count(*) from public.student_groups)||' members='||(select count(*) from public.student_group_members)||' windows='||(select count(*) from private.service_request_windows where scope_key='$A')||' identities='||(select count(*) from auth.identities)"
sha256sum $L/qa-cleanup-p3a1213.sql | cut -c1-16 | sed 's/^/cleanup sha: /'
sql_as postgres -At -f $L/qa-cleanup-p3a1213.sql | tail -1 | sed 's/^/cleanup result (removed|already_absent|remaining|windows): /'
sql_as supabase_admin -At -c "select 'after: qa_users='||(select count(*) from auth.users where raw_user_meta_data->>'qa_run'='p3a1213')||' listings='||(select count(*) from public.listings)||' groups='||(select count(*) from public.student_groups)||' members='||(select count(*) from public.student_group_members)||' windows_any_A='||(select count(*) from private.service_request_windows where scope_key='$A')||' identities='||(select count(*) from auth.identities)||' real_account='||(select count(*) from auth.users where id='11111111-1111-4111-8111-111111111111')||' moderators='||(select count(*) from public.moderators)"
sql_as postgres -At -f $L/qa-residue-p3a1213.sql | sed 's/^/residue (columns|unchecked|cells|refs): /'
