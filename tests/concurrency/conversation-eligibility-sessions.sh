#!/usr/bin/env bash
# A member writes to a listing's owner at the moment the owner is suspended, deleted or unconfirmed,
# or the listing is closed. Whoever is first wins; there is never a conversation that starts after
# the change was committed, no orphan and no deadlock. The same steps against the previous function
# show the gap (E0), so that the test is known to detect it.
source "$(dirname "$0")/cluster.sh"
new=20261220010000_conversation_owner_eligibility
fails=0; result() { echo "$2  $1 ${3:-}"; [ "$2" = PASS ] || fails=$((fails+1)); }
start_cluster
sql_as supabase_admin <<'SQL'
set session_replication_role = replica;
create function public.t_id(k text, n int) returns uuid language sql immutable as $$ select (k||lpad(to_hex(n),7,'0')||'-0000-4000-8000-000000000000')::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select public.t_id('a',g),'e'||g||'@example.invalid',now() from generate_series(1,400) g;
insert into public.profiles(id,display_name,city) select public.t_id('a',g),'Member','Berlin' from generate_series(1,400) g;
insert into public.listings(id,owner_id,kind,status,title,city,price_cents,audience) select public.t_id('b',g),public.t_id('a',g),'marketplace','active','Desk','Berlin',1,'members' from generate_series(1,400) g;
SQL
start_sql() { echo "select set_config('request.jwt.claim.sub',public.t_id('a',$1)::text,true); select public.start_listing_conversation(public.t_id('b',$2));"; }
talk() { { echo "begin;"; start_sql "$1" "$2"; echo "select pg_sleep(${3:-0}); commit;"; } | sql_as authenticated -At 2>&1 || true; }
suspend="insert into public.account_suspensions(user_id,reason) values (public.t_id('a',N),'Synthetic suspension.'); update public.listings set status='closed' where owner_id=public.t_id('a',N);"
count() { sql_as supabase_admin -At -c "select count(*) from public.conversations where listing_id=public.t_id('b',$1)"; }
change() { # owner, sql, role: holds the change open for a second before committing
  printf 'begin;\n%s\nselect pg_sleep(1.2);\ncommit;\n' "${2//N/$1}" | PGOPTIONS="-c client_min_messages=warning ${4:-}" sql_as "${3:-postgres}" >/dev/null 2>"$root/change.err"; }
# E0: the previous function starts a conversation although the suspension is being written.
sql_as postgres -f "$repo/supabase/rollback/$new.down.sql"
change 11 "$suspend" & sleep 0.5; talk 1 11 >/dev/null; wait $!
[ "$(count 11)" = 1 ] && result "E0 control: the previous function has the gap" PASS || result "E0 control" FAIL
sql_as postgres -f "$repo/supabase/migrations/$new.sql"
# E1-E3: the change is first; the member waits and then gets the ordinary "unavailable".
n=20; for case in "E1 suspension|$suspend|postgres" "E2 closing the listing|update public.listings set status='closed' where id=public.t_id('b',N);|postgres" "E3 account deletion|delete from auth.users where id=public.t_id('a',N);|supabase_auth_admin"; do
  IFS='|' read -r name sql role <<< "$case"; n=$((n+1))
  change $n "$sql" "$role" & sleep 0.5; out=$(talk 1 $n); wait $! && okc=1 || okc=0
  [ $okc = 1 ] && [ "$(count $n)" = 0 ] && grep -q 'Listing unavailable for messaging' <<< "$out" && result "$name first: no conversation" PASS || result "$name" FAIL "(changed=$okc, $(count $n): $(tail -1 <<< "$out") $(cat "$root/change.err"))"
done
# E4-E5: the member is first; the change waits, then takes effect.
talk 1 31 1.2 >/dev/null & sleep 0.4; t0=$(date +%s%N); change 31 "$suspend"; waited=$((($(date +%s%N)-t0)/1000000)); wait
[ "$(count 31)" = 1 ] && [ "$(sql_as supabase_admin -At -c "select status from public.listings where id=public.t_id('b',31)")" = closed ] && [ $waited -gt 1700 ] && result "E4 conversation first: suspension waits, then closes the listing" PASS || result "E4" FAIL "(${waited} ms)"
talk 1 32 1.2 >/dev/null & sleep 0.4; sql_as supabase_auth_admin -c "delete from auth.users where id=public.t_id('a',32)"; wait
left=$(sql_as supabase_admin -At -c "select (select count(*) from public.listings where id=public.t_id('b',32))||'/'||(select count(*) from public.conversation_members where user_id=public.t_id('a',32))")
[ "$left" = 0/0 ] && result "E5 conversation first: deletion waits and leaves nothing behind" PASS || result "E5" FAIL "($left)"
# E7-E9: the owner's email confirmation changes at the same moment. The sign-in row is not locked on purpose
# (a message must never hold up a sign-in), so a change that is still being written counts as later.
seen() { sql_as supabase_admin -At -c "select email_confirmed_at is not null from auth.users where id=public.t_id('a',$1)"; }
sql_as supabase_auth_admin -c "update auth.users set email_confirmed_at=null where id=public.t_id('a',41)"
out=$(talk 1 41); [ "$(count 41)" = 0 ] && grep -q 'Listing unavailable for messaging' <<< "$out" && result "E7 confirmation withdrawn: no conversation" PASS || result "E7" FAIL "$out"
change 42 "update auth.users set email_confirmed_at=null where id=public.t_id('a',N);" supabase_auth_admin & sleep 0.4; t0=$(date +%s%N); out=$(talk 1 42); waited=$((($(date +%s%N)-t0)/1000000)); wait $! && okc=1 || okc=0
late=$(talk 2 42)
[ $okc = 1 ] && [ $waited -lt 700 ] && [ "$(count 42)" = 1 ] && [ "$(seen 42)" = f ] && grep -q 'Listing unavailable for messaging' <<< "$late" && result "E8 withdrawal being written: the earlier conversation stands without waiting, the next one is refused" PASS || result "E8" FAIL "(changed=$okc ${waited} ms $(count 42) conversations: $out / $late)"
sql_as supabase_auth_admin -c "update auth.users set email_confirmed_at=null where id=public.t_id('a',43)"
change 43 "update auth.users set email_confirmed_at=now() where id=public.t_id('a',N);" supabase_auth_admin & sleep 0.4; early=$(talk 1 43); before=$(count 43); wait $! && okc=1 || okc=0; talk 1 43 >/dev/null
[ $okc = 1 ] && [ "$before" = 0 ] && grep -q 'Listing unavailable for messaging' <<< "$early" && [ "$(count 43)" = 1 ] && result "E9 confirmation being written: refused until it is committed, then possible" PASS || result "E9" FAIL "(changed=$okc before=$before after=$(count 43): $early)"
# E6: everything at once, with many sessions.
cat > "$root/talk.sql" <<'SQL'
\set c random(101,200)
\set o random(201,400)
begin; select set_config('request.jwt.claim.sub',public.t_id('a',:c)::text,true);
select public.start_listing_conversation(public.t_id('b',:o)); commit;
SQL
url() { echo "postgresql:///gismate?host=$root&port=$port&user=$1"; }
for i in 1 2 3 4 5 6; do (cd "$root" && for k in $(seq 1 60); do pgbench "$(url authenticated)" -n -f talk.sql -c 1 -t 2 2>&1 || true; done > "talk$i.out") & done
for g in $(seq 201 260); do change_now="begin; ${suspend//N/$g} commit;"; sql_as postgres -c "$change_now" >> "$root/w.out" 2>&1 || true; sql_as supabase_auth_admin -c "delete from auth.users where id=public.t_id('a',$((g+60)))" >> "$root/w.out" 2>&1 || true; done & wait
made=$(sql_as supabase_admin -At -c "select count(*) from public.conversations c join public.listings l on l.id=c.listing_id where l.id>=public.t_id('b',201)")
dead=$(cat "$root"/talk*.out "$root/w.out" | grep -ci deadlock || true); werr=$(grep -c ERROR "$root/w.out" || true)
orphans=$(sql_as supabase_admin -At -c "select count(*) from public.conversation_members m where not exists(select 1 from public.profiles p where p.id=m.user_id)")
late=$(sql_as supabase_admin -At -c "select count(*) from public.conversations c join public.listings l on l.id=c.listing_id join public.account_suspensions s on s.user_id=l.owner_id where c.created_at > s.suspended_at + interval '1 second'")
[ "$made" -gt 30 ] && [ "$dead" = 0 ] && [ "$werr" = 0 ] && [ "$orphans" = 0 ] && [ "$late" = 0 ] && result "E6 six parallel members, 60 suspensions, 60 deletions: $made conversations, no deadlock, orphan or late start" PASS || { result "E6" FAIL "(made=$made deadlocks=$dead errors=$werr orphans=$orphans late=$late)"; grep -h ERROR "$root/w.out" | sort | uniq -c | head -3; grep -h ERROR "$root"/talk*.out | sort | uniq -c | head -5; }
echo "fails=$fails"; [ $fails -eq 0 ]
