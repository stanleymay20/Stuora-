#!/usr/bin/env bash
# #151 rollout race: the job_sources migration is applied while employer vacancies and member jobs are
# being created in other sessions. The migration locks listings and employer_jobs against writes before
# it installs the recording triggers and runs the backfill, so every vacancy ends up 'employer' and
# every member job 'member', whichever commits first. C1 shows that the earlier ordering (backfill
# first, triggers later, no lock) loses a vacancy created in between.
source "$(dirname "$0")/cluster.sh"
fails=0; result() { echo "$2  $1 ${3:-}"; [ "$2" = PASS ] || fails=$((fails+1)); }
MIG="$repo/supabase/migrations/20261222090000_job_sources.sql"
SKIP_MIGRATION=20261222090000_job_sources.sql start_cluster
sql_as supabase_admin <<'SQL'
set session_replication_role = replica;
create function public.t_id(k text, n int) returns uuid language sql immutable as $$ select (k||lpad(to_hex(n),7,'0')||'-0000-4000-8000-000000000000')::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select public.t_id('a',g),'boss'||g||'@work.example',now() from generate_series(1,20) g;
insert into auth.users(id,email,email_confirmed_at) select public.t_id('b',g),'m'||g||'@example.invalid',now() from generate_series(1,20) g;
insert into public.profiles(id,display_name,city) select id,'Member','Berlin' from auth.users;
insert into private.employer_window(ends_at) values (statement_timestamp() + interval '2 hours');
insert into private.employer_requests(applicant,request_id,company,domain,state)
  select public.t_id('a',g),public.t_id('e',g),'Employer '||g,'work.example','approved' from generate_series(1,20) g;
SQL
tx() { # user (a1, b2 ...), sql, seconds to hold before commit
  printf "begin;\nselect set_config('request.jwt.claim.sub',public.t_id('%s',%s)::text,true);\n%s\nselect pg_sleep(%s);\ncommit;\n" "${1:0:1}" "${1:1}" "$2" "$3" | sql_as authenticated -At 2>&1 || true; }
vacancy() { tx "a$1" "select 'id=' || public.submit_employer_job(public.t_id('e',$1),'members','Vacancy $1','Berlin','Lab','EUR 20/hour','onsite');" "${2:-0}" | grep -o 'id=[0-9a-f-]*' | cut -c4-; }
member_job() { tx "b$1" "select 'id=' || public.publish_student_activity('job','Tutor $1','Berlin','x','{\"company_name\":\"Family $1\",\"compensation_text\":\"EUR 14/hour\",\"workplace_mode\":\"onsite\"}');" "${2:-0}" | grep -o 'id=[0-9a-f-]*' | cut -c4-; }
origin() { sql_as supabase_admin -At -c "select coalesce((select origin from private.listing_origin where listing_id='$1'),'MISSING')"; }
migrate() { # extra seconds to hold the migration's transaction open before commit
  sed "s/^commit;\$/select pg_sleep(${1:-0});\ncommit;/" "$MIG" | sql_as postgres -At 2>&1 || true; }
timed() { local t0=$(date +%s%N); out=$("$@"); waited=$((($(date +%s%N)-t0)/1000000)); }
reset_migration() { sql_as postgres -At <<'SQL' >/dev/null
drop function if exists public.job_sources(uuid[]);
drop trigger if exists listings_record_job_origin on public.listings;
drop trigger if exists employer_jobs_record_origin on private.employer_jobs;
drop table if exists private.listing_origin;
drop function if exists private.record_member_job_origin(); drop function if exists private.record_employer_job_origin(); drop function if exists private.guard_listing_origin();
SQL
}

# C1 (control): the earlier ordering, without the lock (ledger table created beforehand, so only the
# ordering differs). A vacancy committed between the backfill and the trigger installation is never recorded.
control_sql() { cat <<'SQL'
create table private.listing_origin (listing_id uuid primary key references public.listings(id) on delete cascade, origin text not null, recorded_at timestamptz not null default now());
begin;
insert into private.listing_origin(listing_id, origin) select l.id, case when exists (select 1 from private.employer_jobs j where j.listing_id=l.id) then 'employer' else 'unknown' end from public.listings l where l.kind='job';
select pg_sleep(2);
create function private.record_employer_job_origin() returns trigger language plpgsql security definer set search_path='' as $$ begin insert into private.listing_origin(listing_id, origin) values (new.listing_id,'employer') on conflict (listing_id) do update set origin='employer'; return new; end $$;
create trigger employer_jobs_record_origin after insert on private.employer_jobs for each row execute function private.record_employer_job_origin();
commit;
SQL
}
( control_sql | sql_as postgres -At >/dev/null 2>&1 ) & sleep 0.6; id=$(vacancy 1 0); wait
[ "$(origin "$id")" = MISSING ] && result "C1 control: backfill-then-trigger without a lock misses a concurrent vacancy" PASS || result "C1 control did not reproduce the race" FAIL "($(origin "$id"))"
reset_migration

# P1: a vacancy is being created (held open) when the migration starts: the migration waits for it,
# then its backfill records it as employer.
vacancy 2 1.5 > "$root/p1" & sleep 0.5; timed migrate 0; wait; id=$(cat "$root/p1")
[ -n "$id" ] && [ $waited -gt 700 ] && [ "$(origin "$id")" = employer ] && result "P1 vacancy first: migration waits ${waited} ms, vacancy recorded as employer" PASS || result "P1" FAIL "(${waited} ms, '$id' $(origin "$id"): $out)"
reset_migration

# P2: the migration holds its locks; a vacancy started meanwhile waits, then the trigger records it.
migrate 1.5 > "$root/m2" & sleep 0.5; timed vacancy 3 0; wait; id=$out
[ -n "$id" ] && [ $waited -gt 700 ] && [ "$(origin "$id")" = employer ] && result "P2 migration first: vacancy waits ${waited} ms, recorded as employer by the trigger" PASS || result "P2" FAIL "(${waited} ms, '$id' $(origin "$id"): $(cat "$root/m2"))"
reset_migration

# P3/P4: the same for a member job: recorded as member, never unknown and never missing.
member_job 4 1.5 > "$root/p3" & sleep 0.5; migrate 0 >/dev/null; wait; id=$(cat "$root/p3")
# Created before the migration existed: the backfill cannot prove the route, so it is 'unknown'.
[ "$(origin "$id")" = unknown ] && result "P3 member job committed before the migration: unknown (no proof of route), never community" PASS || result "P3" FAIL "($(origin "$id"))"
reset_migration
migrate 1.5 >/dev/null & sleep 0.5; id=$(member_job 5 0); wait
[ "$(origin "$id")" = member ] && result "P4 member job during the migration: waits, then recorded as member" PASS || result "P4" FAIL "($(origin "$id"))"

# P5: 30 vacancies and member jobs in random order around a reapply (ledger and triggers present).
for n in $(seq 6 20); do ( sleep "0.$((RANDOM % 9))"; vacancy $n 0.05 > "$root/v$n" ) & ( sleep "0.$((RANDOM % 9))"; member_job $n 0.05 > "$root/j$n" ) & done
sleep 0.3; migrate 0.3 >/dev/null; wait
bad=0; for n in $(seq 6 20); do [ "$(origin "$(cat "$root/v$n")")" = employer ] || bad=$((bad+1)); [ "$(origin "$(cat "$root/j$n")")" = member ] || bad=$((bad+1)); done
[ $bad = 0 ] && result "P5 30 creations racing a reapply: every vacancy employer, every member job member" PASS || result "P5" FAIL "($bad wrong)"

echo; [ $fails = 0 ] && echo "ALL PASS" || { echo "$fails FAILED"; exit 1; }
