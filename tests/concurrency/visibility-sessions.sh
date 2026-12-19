#!/usr/bin/env bash
# Readers query while other sessions suspend accounts, withdraw confirmations, hide listings and
# delete accounts. Each change carries a marker in the same transaction, so a reader who sees a
# marked row has seen something that was never visible in any committed state.
source "$(dirname "$0")/cluster.sh"
start_cluster
fails=0; result() { echo "$2  $1 ${3:-}"; [ "$2" = PASS ] || fails=$((fails+1)); }
secs="${1:-8}"
sql_as supabase_admin <<'SQL'
set session_replication_role = replica;
create function public.t_id(k text, n int) returns uuid language sql immutable as $$ select (k||lpad(to_hex(n),7,'0')||'-0000-4000-8000-000000000000')::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select public.t_id('a',g),'u'||g||'@example.invalid',now() from generate_series(1,400) g;
insert into public.profiles(id,display_name,city,is_discoverable,discoverable_consented_at,discovery_audience) select public.t_id('a',g),'okay','Berlin',true,now(),'members' from generate_series(1,400) g;
insert into public.listings(id,owner_id,kind,status,title,city,price_cents,audience) select public.t_id('b',g),public.t_id('a',1+g%400),'marketplace','active','okay','Berlin',1,'members' from generate_series(1,2000) g;
analyze;
SQL
# Reader 1 is never changed. Accounts 2-100 are suspended and unsuspended, 101-200 lose and regain
# confirmation, 201-400 are deleted; listings of accounts 2-100 also flip between active and draft.
cat > "$root/read.sql" <<'SQL'
begin;
select set_config('request.jwt.claim.sub','a0000001-0000-4000-8000-000000000000',true);
select 1/(case when exists(select 1 from public.listings where title <> 'okay') then 0 else 1 end) as hidden_listing_leaked;
select 1/(case when exists(select 1 from public.profiles where display_name <> 'okay') then 0 else 1 end) as suspended_profile_leaked;
commit;
SQL
cat > "$root/write.sql" <<'SQL'
\set s random(2,100)
\set c random(101,200)
\set l random(1,2000)
begin; select pg_advisory_xact_lock(:s);
insert into public.account_suspensions(user_id,reason) values (public.t_id('a',:s),'Synthetic suspension.') on conflict do nothing;
update public.profiles set display_name='HIDDEN' where id=public.t_id('a',:s); commit;
begin; select pg_advisory_xact_lock(:s);
update public.profiles set display_name='okay' where id=public.t_id('a',:s);
delete from public.account_suspensions where user_id=public.t_id('a',:s); commit;
begin; select pg_advisory_xact_lock(:c);
update auth.users set email_confirmed_at=null where id=public.t_id('a',:c);
update public.listings set title='HIDDEN' where owner_id=public.t_id('a',:c); commit;
begin; select pg_advisory_xact_lock(:c);
update public.listings set title='okay' where owner_id=public.t_id('a',:c);
update auth.users set email_confirmed_at=now() where id=public.t_id('a',:c); commit;
begin; select pg_advisory_xact_lock(2+(:l % 99));
update public.listings set status='draft', title='HIDDEN' where id=public.t_id('b',:l) and owner_id in (select public.t_id('a',g) from generate_series(2,100) g); commit;
begin; select pg_advisory_xact_lock(2+(:l % 99));
update public.listings set status='active', title='okay' where id=public.t_id('b',:l) and owner_id in (select public.t_id('a',g) from generate_series(2,100) g); commit;
SQL
url() { echo "postgresql:///gismate?host=$root&port=$port&user=$1"; }
# Test writers bypass app triggers (they model the server), so only visibility is under test.
(cd "$root" && PGOPTIONS="-c client_min_messages=warning -c session_replication_role=replica" pgbench "$(url supabase_admin)" -n -f write.sql -c 4 -j 1 -T "$secs" --max-tries=10 > w.out 2>&1 || true) &
(cd "$root" && pgbench "$(url authenticated)" -n -f read.sql -c 8 -j 1 -T "$secs" > r.out 2>&1 || true) &
for g in $(seq 201 400); do sql_as supabase_auth_admin -c "delete from auth.users where id = 'a$(printf %07x "$g")-0000-4000-8000-000000000000'" >> "$root/d.out" 2>&1 || true; done
wait
reads=$(grep -oE 'actually processed: [0-9]+' "$root/r.out" | grep -oE '[0-9]+$' || echo 0); writes=$(grep -oE 'actually processed: [0-9]+' "$root/w.out" | grep -oE '[0-9]+$' || echo 0)
leaks=$(grep -c 'division by zero' "$root/r.out" || true); errs=$(cat "$root"/[rwd].out | grep -ciE 'error|deadlock' || true)
[ "$reads" -gt 200 ] && [ "$writes" -gt 100 ] && result "V1 enough overlap ($reads read and $writes write rounds)" PASS || result "V1 overlap" FAIL "($reads/$writes)"
[ "$leaks" = 0 ] && result "V2 no reader ever saw a suspended profile, an unconfirmed owner's listing or a draft" PASS || result "V2 leak" FAIL "($leaks)"
[ "$errs" = 0 ] && result "V3 no errors or deadlocks" PASS || { result "V3 errors" FAIL "($errs)"; grep -ihE 'error|deadlock' "$root"/[rwd].out | sort | uniq -c | head -5; }
left=$(sql_as supabase_admin -At -c "select (select count(*) from public.profiles)||'/'||(select count(*) from public.listings l where not exists(select 1 from auth.users u where u.id=l.owner_id))")
[ "$left" = 200/0 ] && result "V4 200 accounts deleted during the run left no listing behind" PASS || result "V4 deletion" FAIL "($left)"
# Positive control: the same reader does notice a marker that is really visible.
sql_as supabase_admin -c "update public.listings set title='HIDDEN' where id=(select id from public.listings where owner_id='a0000002-0000-4000-8000-000000000000' limit 1)"
(cd "$root" && pgbench "$(url authenticated)" -n -f read.sql -c 1 -t 1 2>&1 || true) | grep -q 'division by zero' && result "V5 the detector works" PASS || result "V5 detector" FAIL
echo "fails=$fails"; [ $fails -eq 0 ]
