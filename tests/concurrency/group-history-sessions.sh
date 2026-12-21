#!/usr/bin/env bash
# R-12 under concurrency: a verified-only group is opened to all members at the same moment as someone
# posts, joins or a file is admitted. The existing group-row lock (FOR SHARE in the message, join and
# file-admission paths, against the row lock of the audience UPDATE) must serialise them, so the history
# check never misses content committed just before. H0 shows that without that lock the check is undermined.
source "$(dirname "$0")/cluster.sh"
fails=0; result() { echo "$2  $1 ${3:-}"; [ "$2" = PASS ] || fails=$((fails+1)); }
start_cluster
sql_as supabase_admin <<'SQL'
set session_replication_role = replica;
create function public.t_id(k text, n int) returns uuid language sql immutable as $$ select (k||lpad(to_hex(n),7,'0')||'-0000-4000-8000-000000000000')::uuid $$;
-- a = verified students (legacy student address), b = ordinary members
insert into auth.users(id,email,email_confirmed_at) select public.t_id('a',g),'s'||g||'@gisma-student.com',now() from generate_series(1,200) g;
insert into auth.users(id,email,email_confirmed_at) select public.t_id('b',g),'m'||g||'@example.invalid',now() from generate_series(1,200) g;
insert into public.profiles(id,display_name,city,account_kind) select id,'Member','Berlin','student' from auth.users;
insert into public.student_groups(id,owner_id,name,description,city,topic,audience) select public.t_id('c',g),public.t_id('a',g),'Lerngruppe','Text','Berlin','Study','verified_students' from generate_series(1,200) g;
insert into public.student_group_members(group_id,user_id) select public.t_id('c',g),public.t_id('a',g) from generate_series(1,200) g;
SQL
[ "$(sql_as supabase_admin -At -c "select count(*) filter (where private.is_verified_student(id)) from auth.users")" = 200 ] || { echo "fixture: verified students missing"; exit 1; }
tx() { # role, user number (a or b + n), sql, seconds to hold before commit
  printf "begin;\nselect set_config('request.jwt.claim.sub',public.t_id('%s',%s)::text,true);\n%s\nselect pg_sleep(%s);\ncommit;\n" "${2:0:1}" "${2:1}" "$3" "$4" | sql_as "$1" -At 2>&1 || true; }
post() { tx authenticated "$2" "select public.send_student_group_message(public.t_id('c',$1),'Nur für Verifizierte');" "${3:-0}"; }
widen() { tx authenticated "a$1" "select public.set_student_group_audience(public.t_id('c',$1),'members');" "${2:-0}"; }
join() { tx authenticated "$2" "insert into public.student_group_members(group_id,user_id) values (public.t_id('c',$1),public.t_id('${2:0:1}',${2:1}));" "${3:-0}"; }
file() { tx service_role "a$1" "select public.commit_student_group_file_upload(public.t_id('a',$1),public.t_id('c',$1),public.t_id('f',$1),'notiz.pdf',50,'application/pdf',public.t_id('c',$1)::text||'/'||public.t_id('f',$1)::text||'.pdf','pending_review');" "${2:-0}"; }
audience() { sql_as supabase_admin -At -c "select audience from public.student_groups where id=public.t_id('c',$1)"; }
history() { sql_as supabase_admin -At -c "select (select count(*) from public.student_group_messages where group_id=public.t_id('c',$1))||'/'||(select count(*) from public.student_group_files where group_id=public.t_id('c',$1))||'/'||(select count(*) from public.student_group_members where group_id=public.t_id('c',$1))"; }
stranger_reads() { tx authenticated "b$1" "insert into public.student_group_members(group_id,user_id) values (public.t_id('c',$1),public.t_id('b',$1)); select 'read=' || count(*) from public.student_group_messages where group_id=public.t_id('c',$1);" 0 | grep -o 'read=[0-9]*' || echo refused; }
REFUSED='already has messages, files or members for verified students only'
timed() { local t0=$(date +%s%N); out=$("$@"); waited=$((($(date +%s%N)-t0)/1000000)); }
[ -n "$(sql_as supabase_admin -At -c "select 1 from pg_trigger where tgname='b_group_history_guard'")" ] || { echo "migration 20261220040000 not loaded"; exit 1; }

# H1-H3: the content comes first and is held open; opening the group waits for it and is then refused.
for case in "H1 message|post 1 a1 1.5" "H2 another verified member joins|join 2 a102 1.5" "H3 file admitted|file 3 1.5"; do
  IFS='|' read -r name cmd <<< "$case"; n=$(awk '{print $2}' <<< "$cmd"); $cmd >/dev/null & sleep 0.5; timed widen $n; wait
  [ $waited -gt 700 ] && grep -q "$REFUSED" <<< "$out" && [ "$(audience $n)" = verified_students ] && [ "$(stranger_reads $n)" = refused ] \
    && result "$name first: opening waits ${waited} ms, is refused, group stays verified-only" PASS || result "$name" FAIL "(${waited} ms, $(audience $n), $(history $n): $out)"
done
# H4-H6: opening an empty group comes first and is held open; the content waits, then lands in the now open group.
# That is the order in which it happened, and nothing written for verified students only is exposed.
for case in "H4 message|post 4 a4" "H5 a verified student joins|join 5 a105" "H6 file admitted|file 6"; do
  IFS='|' read -r name cmd <<< "$case"; n=$(awk '{print $2}' <<< "$cmd"); widen $n 1.5 >"$root/w.out" & sleep 0.5; timed $cmd; wait
  [ $waited -gt 700 ] && [ "$(audience $n)" = members ] && ! grep -q ERROR "$root/w.out" && ! grep -q ERROR <<< "$out" \
    && result "$name second: waits ${waited} ms for the opening, then goes into the open group" PASS || result "$name" FAIL "(${waited} ms, $(audience $n), $(history $n): $out $(cat "$root/w.out"))"
done
# H5b: an ordinary member tries to join while the opening is still uncommitted. The audience check refuses
# at once (the group is still verified-only); never a member row in a group that stays verified-only.
widen 7 1.5 >/dev/null & sleep 0.5; out=$(join 7 b7); wait
[ "$(audience 7)" = members ] && grep -q 'open to verified students only' <<< "$out" && result "H5b ordinary member during the opening: refused while it is uncommitted" PASS || result "H5b" FAIL "($(audience 7) $(history 7): $out)"
join 7 b7 >/dev/null; [ "$(history 7)" = 0/0/2 ] && result "H5c the same member can join once the opening is committed" PASS || result "H5c" FAIL "($(history 7))"
# H7: 120 groups, opening and posting at once in random order. Every opening that succeeds must have seen
# no history at the moment of its own commit (it still holds the row, so nothing can slip in afterwards).
for n in $(seq 21 140); do
  ( d=$(awk -v s=$RANDOM 'BEGIN{srand(s); printf "%.2f", rand()*0.08}'); sleep $d; post $n a$n 0.05 > "$root/p$n.out" ) &
  ( d=$(awk -v s=$RANDOM 'BEGIN{srand(s); printf "%.2f", rand()*0.08}'); sleep $d
    tx authenticated a$n "select public.set_student_group_audience(public.t_id('c',$n),'members'); select 'seen=' || ((select count(*) from public.student_group_messages where group_id=public.t_id('c',$n)) + (select count(*) from public.student_group_members where group_id=public.t_id('c',$n) and user_id<>public.t_id('a',$n)));" 0.05 > "$root/w$n.out" ) &
  [ $((n % 20)) = 0 ] && wait
done; wait
opened=0; refused=0; bad=0; other=0
for n in $(seq 21 140); do
  if grep -q "seen=0" "$root/w$n.out"; then opened=$((opened+1)); elif grep -q "$REFUSED" "$root/w$n.out"; then refused=$((refused+1)); [ "$(audience $n)" = verified_students ] || bad=$((bad+1)); else bad=$((bad+1)); fi
  grep -qE "deadlock|ERROR" "$root/p$n.out" && other=$((other+1))
  [ "$(audience $n)" = members ] && ! grep -q "seen=0" "$root/w$n.out" && bad=$((bad+1))
done
[ $bad = 0 ] && [ $other = 0 ] && [ $((opened+refused)) = 120 ] && result "H7 120 races: $opened opened with no history at commit, $refused refused, no error, no deadlock" PASS || result "H7" FAIL "(opened $opened refused $refused bad $bad post errors $other)"

# R-15: use real RPCs, two reports per listing and the existing per-owner row lock.
sql_as supabase_admin -c "insert into public.moderators(user_id) values(public.t_id('b',200))"
for n in 141 142 143; do
  out=$(tx authenticated a$n "select public.save_student_listing(null,'marketplace','QA concurrency item','','Berlin',50000,'room',false,false,'good');" 0)
  ! grep -q ERROR <<< "$out" || { echo "R15 fixture listing: $out"; exit 1; }
  lid=$(sql_as supabase_admin -At -c "select id from public.listings where owner_id=public.t_id('a',$n)")
  [ -n "$lid" ] || { echo "R15 fixture listing missing"; exit 1; }
  for reporter in "$n" "$((n+5))"; do
    out=$(tx authenticated b$reporter "select public.report_content('listing','$lid','spam','QA race test');" 0)
    ! grep -q ERROR <<< "$out" || { echo "R15 fixture report: $out"; exit 1; }
  done
  first=$(sql_as supabase_admin -At -c "select id from public.reports where listing_id='$lid' and reporter_id=public.t_id('b',$n)")
  out=$(tx authenticated b200 "select public.moderate_report('$first','suspend_user','QA initial suspension.'); select public.lift_suspension(public.t_id('a',$n),'QA appeal accepted.');" 0)
  ! grep -q ERROR <<< "$out" || { echo "R15 fixture suspension: $out"; exit 1; }
done
listing_for() { sql_as supabase_admin -At -c "select id from public.listings where owner_id=public.t_id('a',$1)"; }
moderate_race() { local lid=$(listing_for "$1"); local rid=$(sql_as supabase_admin -At -c "select id from public.reports where listing_id='$lid' and reporter_id=public.t_id('b',$(($1+5)))"); tx authenticated b200 "select public.moderate_report('$rid','$2','QA repeat moderator action.');" "${3:-0}"; }
republish_race() { local lid=$(listing_for "$1"); tx authenticated a$1 "select public.republish_listing_after_suspension('$lid');" "${2:-0}"; }
listing_state() { sql_as supabase_admin -At -c "select l.status::text||'/'||(select count(*) from private.suspension_closed_listings s where s.listing_id=l.id) from public.listings l where l.owner_id=public.t_id('a',$1)"; }
moderate_race 141 suspend_user 1.5 > "$root/r15-first.out" & sleep 0.5; timed republish_race 141; wait
[ "$waited" -gt 700 ] && grep -q 'Your GISMATE account is suspended' <<< "$out" && ! grep -q ERROR "$root/r15-first.out" && [ "$(listing_state 141)" = closed/1 ] && result "R15 suspension first: republish waits and is denied" PASS || result "R15 suspension first" FAIL "($waited $out $(listing_state 141))"
republish_race 142 1.5 > "$root/r15-republish.out" & sleep 0.5; timed moderate_race 142 suspend_user; wait
[ "$waited" -gt 700 ] && ! grep -q ERROR <<< "$out" && ! grep -q ERROR "$root/r15-republish.out" && [ "$(listing_state 142)" = closed/1 ] && result "R15 republish first: suspension waits, closes it again" PASS || result "R15 republish first" FAIL "($waited $out $(listing_state 142))"
moderate_race 143 remove_content 1.5 > "$root/r15-remove.out" & sleep 0.5; timed republish_race 143; wait
[ "$waited" -gt 700 ] && grep -q 'This listing cannot be republished' <<< "$out" && ! grep -q ERROR "$root/r15-remove.out" && [ "$(listing_state 143)" = closed/0 ] && result "R15 explicit takedown first: republish waits and is denied" PASS || result "R15 explicit takedown first" FAIL "($waited $out $(listing_state 143))"

# H0: control. Without the group lock in the message path the check misses a message that is being written.
sql_as postgres <<'SQL'
create or replace function private.guard_student_group_message_insert() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is distinct from new.author_id
     or not exists (select 1 from public.student_group_members m where m.group_id = new.group_id and m.user_id = new.author_id)
     or exists (select 1 from public.student_group_bans b where b.group_id = new.group_id and b.user_id = new.author_id) then
    raise exception 'Group posting unavailable' using errcode = '42501';
  end if;
  return new;
end $$;
SQL
post 199 a199 1.5 >/dev/null & sleep 0.5; timed widen 199; wait
[ "$(audience 199)" = members ] && [ "$(stranger_reads 199)" = read=1 ] && result "H0 control: without the existing lock the message of a verified-only group leaks" PASS || result "H0 control" FAIL "($(audience 199) $out)"
echo "fails=$fails"; [ $fails -eq 0 ]
