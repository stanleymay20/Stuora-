-- ROLLBACK-ONLY staging acceptance: GISMATE open-registration role matrix.
-- Never execute in production. Runs against the real staging policies,
-- triggers and functions as `anon` / `authenticated` with a JWT subject.
-- Identities are SIMULATED (created inside this transaction and discarded);
-- this is backend evidence, not app or device acceptance.
--
-- Roles: G general member (personal email), U unconfirmed email, L legacy
-- GISMA login student, V personal-email member verified through a university
-- affiliation, M moderator only, D platform admin only, S suspended member,
-- and the platform owner's real account O (read-only checks, rolled back).
--
-- The script always ends by raising an exception carrying every result, so the
-- transaction is rolled back even if the final ROLLBACK is skipped. It avoids
-- DELETE so the Supabase console does not ask for confirmation.
begin;
create temporary table _r (n serial, step text, ok boolean, detail text) on commit drop;
create temporary table _ids (k text primary key, v uuid) on commit drop;
grant select, insert on _r to authenticated, anon;
grant select, insert, update on _ids to authenticated, anon;
grant usage on sequence _r_n_seq to authenticated, anon;

-- expect(step, sql, should_succeed)
create function pg_temp.expect(p_step text, p_sql text, p_ok boolean) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into _r(step, ok, detail) values (p_step, p_ok, 'succeeded');
exception when others then
  insert into _r(step, ok, detail) values (p_step, not p_ok, sqlstate || ' ' || left(sqlerrm, 90));
end $$;
-- check(step, boolean sql)
create function pg_temp.check(p_step text, p_sql text) returns void language plpgsql as $$
declare b boolean;
begin
  execute p_sql into b;
  insert into _r(step, ok, detail) values (p_step, coalesce(b, false), coalesce(b::text, 'null'));
exception when others then
  insert into _r(step, ok, detail) values (p_step, false, sqlstate || ' ' || left(sqlerrm, 90));
end $$;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from _ids where k = p_k $$;
grant execute on function pg_temp.expect(text, text, boolean), pg_temp.check(text, text), pg_temp.id(text) to authenticated, anon;

insert into _ids values
  ('g', gen_random_uuid()), ('u', gen_random_uuid()), ('l', gen_random_uuid()), ('v', gen_random_uuid()),
  ('m', gen_random_uuid()), ('d', gen_random_uuid()), ('s', gen_random_uuid()),
  ('o', '78d4372a-dfb9-4289-b453-ba20530cf587');
insert into auth.users (id, email, email_confirmed_at, aud, role)
select v, 'qa-' || k || '-' || substr(md5(random()::text), 1, 8) ||
          case k when 'l' then '@gisma-student.com' else '@example.invalid' end,
       case k when 'u' then null else now() end, 'authenticated', 'authenticated'
  from _ids where k <> 'o';
insert into public.profiles (id, display_name, city)
select v, 'QA ' || upper(k), 'Berlin' from _ids where k <> 'o';
insert into public.moderators (user_id) values (pg_temp.id('m'));
insert into private.platform_admins (user_id, role) values (pg_temp.id('d'), 'admin');
insert into public.account_suspensions (user_id, reason) values (pg_temp.id('s'), 'Rollback-only QA suspension check.');
-- V proves a gisma-student.com address through the verification flow's end state.
insert into public.student_affiliations (user_id, institution_id, email, domain, grants_student, expires_at)
values (pg_temp.id('v'), '6a5d2c1e-0000-4000-8000-000000000001',
        'qa-v-' || substr(md5(random()::text), 1, 8) || '@gisma-student.com', 'gisma-student.com', true, now() + interval '1 year');
insert into _ids select 'v_aff', id from public.student_affiliations where user_id = pg_temp.id('v');
select private.sync_student_status(pg_temp.id('v'));
select private.sync_student_status(pg_temp.id('l'));

-- Entitlements as the server derives them.
select pg_temp.check('G is a member, not a verified student', $q$select private.is_member(pg_temp.id('g')) and not private.is_verified_student(pg_temp.id('g'))$q$);
select pg_temp.check('U (unconfirmed email) is not a member', $q$select not private.is_member(pg_temp.id('u'))$q$);
select pg_temp.check('L (GISMA login) is a verified student', $q$select private.is_verified_student(pg_temp.id('l'))$q$);
select pg_temp.check('V (personal login + verified university address) is a verified student', $q$select private.is_verified_student(pg_temp.id('v'))$q$);
select pg_temp.check('S (suspended) is not an active member', $q$select not private.is_member(pg_temp.id('s'))$q$);
select pg_temp.check('M is a moderator and not an administrator', $q$select private.is_moderator(pg_temp.id('m')) and not private.is_platform_admin(pg_temp.id('m'))$q$);
select pg_temp.check('D is an administrator and not a moderator', $q$select private.is_platform_admin(pg_temp.id('d')) and not private.is_moderator(pg_temp.id('d'))$q$);
select pg_temp.check('Owner account holds owner role and moderator role separately',
  $q$select exists(select 1 from private.platform_admins where user_id = pg_temp.id('o') and role = 'owner')
          and exists(select 1 from public.moderators where user_id = pg_temp.id('o'))$q$);

-- G: general member journey -------------------------------------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('g')::text, true);
set local role authenticated;
do $$ declare v uuid; begin
  v := public.save_student_listing(null,'marketplace','QA member desk','Rollback-only','Berlin',0,null,null,null,'good');
  insert into _ids values ('g_desk', v);
  v := public.save_student_listing(null,'housing','QA member room','Rollback-only','Berlin',45000,'room',false,false,'good');
  insert into _ids values ('g_room', v);
  v := public.publish_student_activity('job','QA member job','Berlin','Rollback-only',
         '{"company_name":"QA Cafe","compensation_text":"EUR 14/hour","workplace_mode":"onsite"}'::jsonb);
  insert into _ids values ('g_job', v);
  v := public.publish_student_activity('trip','QA member trip','Berlin','Rollback-only',
         '{"destination":"Potsdam","starts_at":"2099-01-01T09:00:00Z","capacity":5}'::jsonb);
  insert into _ids values ('g_trip', v);
  v := public.create_student_group('QA open circle','Rollback-only','Berlin','Study');
  insert into _ids values ('g_group', v);
  insert into _r(step, ok, detail) values ('G posts marketplace, housing, job, trip and a group', true, 'ok');
exception when others then
  insert into _r(step, ok, detail) values ('G posts marketplace, housing, job, trip and a group', false, sqlstate || ' ' || left(sqlerrm, 90));
end $$;
select pg_temp.check('G content defaults to the all-members audience',
  $q$select bool_and(audience = 'members') from public.listings where owner_id = pg_temp.id('g')$q$);
select pg_temp.check('G job and trip await moderation',
  $q$select bool_and(review_status = 'pending') from public.listings where id in (pg_temp.id('g_job'), pg_temp.id('g_trip'))$q$);
select pg_temp.expect('G cannot limit own listing to verified students',
  $q$select public.set_listing_audience(pg_temp.id('g_desk'), 'verified_students')$q$, false);
select pg_temp.expect('G cannot call the service-only verification issuer',
  $q$select public.begin_institution_email_challenge(pg_temp.id('g'), 'x@gisma-student.com', repeat('a',16), repeat('0',64))$q$, false);
select pg_temp.expect('G cannot read platform administrators', $q$select count(*) from private.platform_admins$q$, false);
select pg_temp.expect('G cannot list institution requests', $q$select count(*) from public.admin_list_institution_requests()$q$, false);
select pg_temp.expect('G cannot use the admin affiliation lookup', $q$select count(*) from public.admin_find_student_affiliations('qa')$q$, false);
select pg_temp.expect('G cannot add an institution domain',
  $q$select public.admin_upsert_institution_domain('QA Uni','DE',null,'qa-uni.example','students',false,true)$q$, false);
select pg_temp.expect('G cannot review activities', $q$select public.review_student_activity(pg_temp.id('g_job'),'approve','Self approval attempt.')$q$, false);
select pg_temp.check('G export includes verification and audience data',
  $q$select (d ? 'student_affiliations') and (d ? 'institution_requests') and (d ? 'directory_audience') and (d ? 'listing_audiences')
     from (select public.export_my_data() d) x$q$);
reset role;

-- V: verified student limits content to verified students -------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('v')::text, true);
set local role authenticated;
do $$ declare v uuid; begin
  v := public.save_student_listing(null,'marketplace','QA students-only desk','Rollback-only','Berlin',0,null,null,null,'good');
  insert into _ids values ('v_desk', v);
  perform public.set_listing_audience(v, 'verified_students');
  v := public.publish_student_activity('event','QA students-only event','Berlin','Rollback-only',
         '{"venue_name":"QA Hall","starts_at":"2099-01-01T12:00:00Z","capacity":5}'::jsonb);
  insert into _ids values ('v_event', v);
  perform public.set_listing_audience(v, 'verified_students');
  v := public.create_student_group('QA students-only circle','Rollback-only','Berlin','Study');
  insert into _ids values ('v_group', v);
  perform public.set_student_group_audience(v, 'verified_students');
  insert into _r(step, ok, detail) values ('V limits a desk, an event and a group to verified students', true, 'ok');
exception when others then
  insert into _r(step, ok, detail) values ('V limits a desk, an event and a group to verified students', false, sqlstate || ' ' || left(sqlerrm, 90));
end $$;
select pg_temp.check('V sees G''s member desk', $q$select exists(select 1 from public.listings where id = pg_temp.id('g_desk'))$q$);
select pg_temp.expect('V saves G''s member desk', $q$insert into public.saved_listings (user_id, listing_id) values (pg_temp.id('v'), pg_temp.id('g_desk'))$q$, true);
select pg_temp.expect('V joins G''s member group', $q$insert into public.student_group_members (group_id, user_id) values (pg_temp.id('g_group'), pg_temp.id('v'))$q$, true);
reset role;

-- M (moderator only) ---------------------------------------------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('m')::text, true);
set local role authenticated;
select pg_temp.expect('M approves G''s job', $q$select public.review_student_activity(pg_temp.id('g_job'),'approve','Employer and pay checked.')$q$, true);
select pg_temp.expect('M approves G''s trip', $q$select public.review_student_activity(pg_temp.id('g_trip'),'approve','Destination and date checked.')$q$, true);
select pg_temp.expect('M approves V''s students-only event', $q$select public.review_student_activity(pg_temp.id('v_event'),'approve','Venue and date checked.')$q$, true);
select pg_temp.expect('M (moderator only) cannot list institution requests', $q$select count(*) from public.admin_list_institution_requests()$q$, false);
select pg_temp.expect('M (moderator only) cannot use the admin affiliation lookup', $q$select count(*) from public.admin_find_student_affiliations('qa')$q$, false);
select pg_temp.expect('M (moderator only) cannot add an institution domain',
  $q$select public.admin_upsert_institution_domain('QA Uni','DE',null,'qa-uni.example','students',false,true)$q$, false);
reset role;
select pg_temp.check('Approval notice names the audience',
  $q$select exists(select 1 from public.moderation_notices where user_id = pg_temp.id('v') and message like '%visible to verified students.%')
          and exists(select 1 from public.moderation_notices where user_id = pg_temp.id('g') and message like '%visible to GISMATE members.%')$q$);

-- D (administrator only) -------------------------------------------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('d')::text, true);
set local role authenticated;
select pg_temp.expect('D lists institution requests', $q$select count(*) from public.admin_list_institution_requests()$q$, true);
select pg_temp.expect('D cannot register a consumer mail domain as a university',
  $q$select public.admin_upsert_institution_domain('QA Mail','DE',null,'gmail.com','students',false,true)$q$, false);
select pg_temp.expect('D cannot register a bare public suffix', $q$select public.admin_upsert_institution_domain('QA Suffix','GB',null,'ac.uk','students',false,true)$q$, false);
select pg_temp.expect('D (administrator only) cannot review activities',
  $q$select public.review_student_activity(pg_temp.id('g_job'),'reject','Administrator attempt.')$q$, false);
select pg_temp.expect('D (administrator only) cannot open the moderation queue', $q$select count(*) from public.moderation_queue('open', 10)$q$, false);
reset role;

-- G after review: member opportunities yes, student-only no ------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('g')::text, true);
set local role authenticated;
select pg_temp.check('G cannot see V''s students-only desk', $q$select not exists(select 1 from public.listings where id = pg_temp.id('v_desk'))$q$);
select pg_temp.check('G cannot see V''s students-only group', $q$select not exists(select 1 from public.student_groups where id = pg_temp.id('v_group'))$q$);
select pg_temp.expect('G cannot save V''s students-only desk', $q$insert into public.saved_listings (user_id, listing_id) values (pg_temp.id('g'), pg_temp.id('v_desk'))$q$, false);
select pg_temp.expect('G cannot join V''s students-only group', $q$insert into public.student_group_members (group_id, user_id) values (pg_temp.id('v_group'), pg_temp.id('g'))$q$, false);
select pg_temp.expect('G cannot join V''s students-only event', $q$select public.student_activity_response(pg_temp.id('v_event'),'join','')$q$, false);
reset role;

-- V and L use member opportunities ----------------------------------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('v')::text, true);
set local role authenticated;
select pg_temp.expect('V applies to G''s approved job', $q$select public.student_activity_response(pg_temp.id('g_job'),'apply','Hello, rollback-only application.')$q$, true);
select pg_temp.expect('V joins G''s approved trip', $q$select public.student_activity_response(pg_temp.id('g_trip'),'join','')$q$, true);
reset role;
select set_config('request.jwt.claim.sub', pg_temp.id('l')::text, true);
set local role authenticated;
select pg_temp.check('L (GISMA login) sees V''s students-only desk', $q$select exists(select 1 from public.listings where id = pg_temp.id('v_desk'))$q$);
select pg_temp.expect('L joins V''s students-only event', $q$select public.student_activity_response(pg_temp.id('v_event'),'join','')$q$, true);
reset role;

-- U (unconfirmed) and S (suspended) ------------------------------------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('u')::text, true);
set local role authenticated;
select pg_temp.check('U cannot see member listings', $q$select not exists(select 1 from public.listings where id = pg_temp.id('g_desk'))$q$);
select pg_temp.expect('U cannot post a listing', $q$select public.save_student_listing(null,'marketplace','QA unconfirmed desk','Rollback-only','Berlin',0,null,null,null,'good')$q$, false);
reset role;
select set_config('request.jwt.claim.sub', pg_temp.id('s')::text, true);
set local role authenticated;
select pg_temp.expect('S cannot post a listing', $q$select public.save_student_listing(null,'marketplace','QA suspended desk','Rollback-only','Berlin',0,null,null,null,'good')$q$, false);
select pg_temp.expect('S cannot join the directory', $q$select public.set_profile_discovery(true)$q$, false);
select pg_temp.expect('S cannot join a trip', $q$select public.student_activity_response(pg_temp.id('g_trip'),'join','')$q$, false);
reset role;

-- Administrator revocation removes student-only access -----------------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('d')::text, true);
set local role authenticated;
select pg_temp.check('D finds V''s affiliation through the admin lookup',
  $q$select exists(select 1 from public.admin_find_student_affiliations('qa-v-') where id = pg_temp.id('v_aff'))$q$);
select pg_temp.expect('D revokes V''s university affiliation',
  $q$select public.admin_revoke_student_affiliation(pg_temp.id('v_aff'), 'Rollback-only QA revocation.')$q$, true);
reset role;
select pg_temp.check('V is no longer a verified student after revocation', $q$select not private.is_verified_student(pg_temp.id('v'))$q$);
select set_config('request.jwt.claim.sub', pg_temp.id('v')::text, true);
set local role authenticated;
select pg_temp.check('V keeps its own students-only desk visible to itself', $q$select exists(select 1 from public.listings where id = pg_temp.id('v_desk'))$q$);
select pg_temp.check('V still sees member content', $q$select exists(select 1 from public.listings where id = pg_temp.id('g_desk'))$q$);
reset role;

-- O: the owner's real account (separate owner and moderator powers) ---------------------
select set_config('request.jwt.claim.sub', pg_temp.id('o')::text, true);
set local role authenticated;
select pg_temp.expect('Owner lists institution requests', $q$select count(*) from public.admin_list_institution_requests()$q$, true);
select pg_temp.expect('Owner opens the moderation queue', $q$select count(*) from public.moderation_queue('open', 10)$q$, true);
select pg_temp.check('Owner is a verified student (GISMA login)', $q$select coalesce((public.my_student_verification() ->> 'verified_student')::boolean, false)$q$);
reset role;

-- Signed-out visitor --------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '', true);
set local role anon;
select pg_temp.expect('Signed-out: no listings', $q$do $x$ begin if exists(select 1 from public.listings) then raise exception 'listings visible'; end if; exception when insufficient_privilege then null; end $x$$q$, true);
select pg_temp.expect('Signed-out: no profiles', $q$do $x$ begin if exists(select 1 from public.profiles) then raise exception 'profiles visible'; end if; exception when insufficient_privilege then null; end $x$$q$, true);
select pg_temp.expect('Signed-out: no university affiliations', $q$select count(*) from public.student_affiliations$q$, false);
select pg_temp.expect('Signed-out: cannot confirm a code', $q$select public.confirm_institution_email('123456')$q$, false);
select pg_temp.expect('Signed-out: cannot export data', $q$select public.export_my_data()$q$, false);
reset role;

-- Security review fixes (20261209170000) on the live schema ------------------------------
select set_config('request.jwt.claim.sub', pg_temp.id('l')::text, true);
set local role authenticated;
select pg_temp.expect('F-01 L cannot insert a report directly (framing S for G''s desk)',
  $q$insert into public.reports (reporter_id, listing_id, reported_user_id, reason) values (pg_temp.id('l'), pg_temp.id('g_desk'), pg_temp.id('s'), 'fraud')$q$, false);
select pg_temp.expect('F-01 L reports G''s desk through report_content',
  $q$insert into _ids select 'l_report', public.report_content('listing', pg_temp.id('g_desk'), 'spam', 'Rollback-only QA report.')$q$, true);
select pg_temp.expect('F-02 L cannot insert a job application directly',
  $q$insert into public.job_applications (job_listing_id, applicant_id, cover_note) values (pg_temp.id('g_desk'), pg_temp.id('l'), 'x')$q$, false);
select pg_temp.expect('F-15 L cannot rewrite saved items', $q$update public.saved_listings set created_at = now() where user_id = pg_temp.id('l')$q$, false);
reset role;
select pg_temp.check('F-01 the report names the desk''s author', $q$select reported_user_id = pg_temp.id('g') from public.reports where id = pg_temp.id('l_report')$q$);
select pg_temp.check('F-03 canonical mailbox ignores case and +tags', $q$select private.canonical_email(' A.B+x@Uni.Example ') = 'a.b@uni.example'$q$);
select pg_temp.check('F-04 the revoked address is blocked at address level',
  $q$select exists(select 1 from private.blocked_mailboxes b join public.student_affiliations a on b.mailbox_sha256 = private.mailbox_hash(a.email) where a.id = pg_temp.id('v_aff') and b.reason = 'admin_revoked')$q$);
select pg_temp.check('F-04 the suspended member''s login is blocked',
  $q$select exists(select 1 from private.blocked_mailboxes b join auth.users u on b.mailbox_sha256 = private.mailbox_hash(u.email) where u.id = pg_temp.id('s') and b.reason = 'suspension')$q$);
insert into public.moderators (user_id) values (pg_temp.id('s'));
select pg_temp.check('F-07 a suspended moderator has no moderator powers', $q$select not private.is_moderator(pg_temp.id('s'))$q$);
select pg_temp.check('F-07 an unsuspended moderator keeps them', $q$select private.is_moderator(pg_temp.id('m'))$q$);
select pg_temp.check('F-08 reports survive their reporter', $q$select confdeltype = 'n' from pg_constraint where conname = 'reports_reporter_id_fkey'$q$);
insert into _ids values ('t', gen_random_uuid());
insert into auth.users (id, email, email_confirmed_at, aud, role)
values (pg_temp.id('t'), 'qa-t+' || substr(md5(random()::text), 1, 8) || '@gisma-student.com', now(), 'authenticated', 'authenticated');
select pg_temp.check('F-12 a +tag GISMA login does not qualify as a student login', $q$select not private.has_gisma_student_email(pg_temp.id('t'))$q$);
select pg_temp.check('F-12 a plain GISMA login still does', $q$select private.has_gisma_student_email(pg_temp.id('l'))$q$);

do $$ begin
  raise exception 'STUORA_QA_RESULT %', (select json_build_object(
    'passed', count(*) filter (where ok), 'failed', count(*) filter (where not ok),
    'failures', coalesce(json_agg(json_build_object('step', step, 'detail', detail) order by n) filter (where not ok), '[]'::json),
    'steps', count(*)) from _r);
end $$;
rollback;
