-- Listing-photo storage isolation on staging (rollback-only; leaves nothing behind).
-- Run after 20261124121000_private_listing_media_bucket. Expected: 5 passed, 0 failed.
-- First run: 11 Dec 2026 on uptjcspizukpjcoayhtn, 5/5.
begin;
create temporary table _r (n serial, step text, ok boolean, detail text) on commit drop;
create temporary table _ids (k text primary key, v uuid) on commit drop;
grant select, insert on _r to authenticated, anon; grant select, insert on _ids to authenticated, anon; grant usage on sequence _r_n_seq to authenticated, anon;
create function pg_temp.check(p_step text, p_sql text) returns void language plpgsql as $$
declare b boolean; begin execute p_sql into b; insert into _r(step, ok, detail) values (p_step, coalesce(b,false), coalesce(b::text,'null'));
exception when others then insert into _r(step, ok, detail) values (p_step, false, sqlstate||' '||left(sqlerrm,90)); end $$;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from _ids where k = p_k $$;
grant execute on function pg_temp.check(text,text), pg_temp.id(text) to authenticated, anon;
insert into _ids values ('g', gen_random_uuid()), ('l', gen_random_uuid());
insert into auth.users (id, email, email_confirmed_at, aud, role)
select v, 'qa-photo-' || k || '-' || substr(md5(random()::text),1,8) || case k when 'l' then '@gisma-student.com' else '@example.invalid' end, now(), 'authenticated', 'authenticated' from _ids;
insert into public.profiles (id, display_name, city) select v, 'QA photo ' || k, 'Berlin' from _ids;
select private.sync_student_status(pg_temp.id('l'));
select set_config('request.jwt.claim.sub', pg_temp.id('g')::text, true); set local role authenticated;
insert into _ids select 'g_desk', public.save_student_listing(null,'marketplace','QA member desk','Rollback-only','Berlin',0,null,null,null,'good');
reset role;
select set_config('request.jwt.claim.sub', pg_temp.id('l')::text, true); set local role authenticated;
insert into _ids select 'l_desk', public.save_student_listing_for_audience('verified_students','marketplace','QA students-only desk','Rollback-only','Berlin',0,null,null,null,'good');
reset role;
insert into storage.objects (bucket_id, name, owner) values
  ('listing-media', pg_temp.id('g')::text || '/' || pg_temp.id('g_desk')::text || '/qa.webp', pg_temp.id('g')),
  ('listing-media', pg_temp.id('l')::text || '/' || pg_temp.id('l_desk')::text || '/qa.webp', pg_temp.id('l'));
insert into public.listing_media (listing_id, object_path) values
  (pg_temp.id('g_desk'), pg_temp.id('g')::text || '/' || pg_temp.id('g_desk')::text || '/qa.webp'),
  (pg_temp.id('l_desk'), pg_temp.id('l')::text || '/' || pg_temp.id('l_desk')::text || '/qa.webp');
select pg_temp.check('bucket listing-media is private', $q$select not public from storage.buckets where id = 'listing-media'$q$);
select set_config('request.jwt.claim.sub', pg_temp.id('g')::text, true); set local role authenticated;
select pg_temp.check('member reads the photo on a members listing', $q$select count(*) = 1 from storage.objects where name like '%' || pg_temp.id('g_desk')::text || '%'$q$);
select pg_temp.check('member cannot read the photo on a students-only listing', $q$select count(*) = 0 from storage.objects where name like '%' || pg_temp.id('l_desk')::text || '%'$q$);
reset role;
select set_config('request.jwt.claim.sub', pg_temp.id('l')::text, true); set local role authenticated;
select pg_temp.check('verified student reads both photos', $q$select count(*) = 2 from storage.objects where bucket_id = 'listing-media' and (name like '%' || pg_temp.id('l_desk')::text || '%' or name like '%' || pg_temp.id('g_desk')::text || '%')$q$);
reset role;
select set_config('request.jwt.claim.sub', '', true); set local role anon;
select pg_temp.check('signed-out visitor reads no listing photo', $q$select count(*) = 0 from storage.objects where bucket_id = 'listing-media'$q$);
reset role;
do $$ begin raise exception 'STUORA_QA_RESULT %', (select json_build_object('passed', count(*) filter (where ok), 'failed', count(*) filter (where not ok), 'steps', json_agg(json_build_object('step', step, 'ok', ok, 'detail', detail) order by n)) from _r); end $$;
rollback;
