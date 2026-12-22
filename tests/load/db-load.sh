#!/usr/bin/env bash
# Database load test: the app's own read queries, as signed-in members, through the real
# policies, against an ISOLATED throwaway cluster with synthetic rows. Measures the database
# only: no network, Auth, PostgREST or Edge Functions. Never point it at a hosted project.
#
#   [DATA=normal|adverse] [RULES=new|old] [MEMBERS=5000] [LISTINGS=20000] tests/load/db-load.sh [clients=20] [seconds=10]
#
# normal   3% of owners unconfirmed, 0.5% of members suspended
# adverse  40% of owners unconfirmed, 20% of members suspended
# old      applies the rollback first, i.e. the per-row rules before 20261219060000
# Both: 60% of listings active; mixed kinds, audiences and review states; a few owners hold
# most listings; most rows in Berlin; 400-character descriptions.
source "$(dirname "$0")/../concurrency/cluster.sh"
clients="${1:-20}"; secs="${2:-10}"; M="${MEMBERS:-5000}"; L="${LISTINGS:-20000}"
case "${DATA:-normal}" in normal) unconf=3; susp=0.5;; adverse) unconf=40; susp=20;; *) echo "DATA?" >&2; exit 2;; esac
start_cluster
[ "${RULES:-new}" = old ] && sql_as postgres -f "$repo/supabase/rollback/20261219060000_fast_visibility_rules.down.sql"
sql_as supabase_admin -v M="$M" -v L="$L" -v unconf="$unconf" -v susp="$susp" <<'SQL'
select setseed(0.42) \g /dev/null
set session_replication_role = replica;
create function pg_temp.u(n bigint, k text) returns uuid language sql immutable as $$ select (k||lpad(to_hex(n),7,'0')||'-0000-4000-8000-000000000000')::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.u(g,'a'),'load'||g||'@example.invalid',case when random()*100 >= :unconf or g<=200 then now() end from generate_series(1,:M) g;
insert into public.profiles(id,display_name,city,is_discoverable,discoverable_consented_at,discovery_audience) select pg_temp.u(g,'a'),'Member '||g,'Berlin',random()<0.7,now(),(case when random()<0.8 then 'members' else 'verified_students' end)::public.content_audience from generate_series(1,:M) g;
insert into public.account_suspensions(user_id,reason) select pg_temp.u(g,'a'),'Synthetic suspension.' from generate_series(201,:M) g where random()*100 < :susp;
insert into public.listings(id,owner_id,kind,status,title,description,city,price_cents,review_status,audience,created_at)
 select pg_temp.u(g,'b'),pg_temp.u(1+floor(:M*power(random(),3))::int,'a'),k::public.listing_kind,(case when s<0.6 then 'active' when s<0.85 then 'closed' when s<0.95 then 'draft' else 'reserved' end)::public.listing_status,
  (array['Schreibtisch','Fahrrad','Lampe','WG-Zimmer','Stuhl','Sofa','Bücher','Regal','Monitor','Kühlschrank'])[1+floor(random()*10)::int]||' '||g,repeat('Gut erhalten, Abholung möglich. ',13),
  (array['Berlin','Berlin','Berlin','Berlin','Berlin','Berlin','Potsdam','Hamburg','München','Leipzig'])[1+floor(random()*10)::int],(random()*90000)::int,
  case when k in ('job','trip','event') then (case when random()<0.8 then 'approved' when random()<0.7 then 'pending' else 'rejected' end) else 'not_required' end,
  (case when random()<0.8 then 'members' else 'verified_students' end)::public.content_audience,now()-random()*interval '120 days'
 from (select g,random() s,(array['marketplace','marketplace','marketplace','marketplace','marketplace','housing','housing','job','trip','event'])[1+floor(random()*10)::int] k from generate_series(1,:L) g) x;
insert into public.marketplace_details(listing_id) select id from public.listings where kind='marketplace';
insert into public.student_groups(id,owner_id,name,city,topic) select pg_temp.u(g,'d'),pg_temp.u(g,'a'),'Group '||g,'Berlin','Study' from generate_series(1,300) g;
analyze;
SQL
echo "data=${DATA:-normal} rules=${RULES:-new} members=$M listings=$L clients=$clients seconds=$secs; $(sql_as supabase_admin -At -c "select 'owners with listings '||count(distinct owner_id)||', of them unconfirmed '||count(distinct owner_id) filter (where not private.is_eligible_listing_owner(owner_id)) from public.listings"), suspended $(sql_as supabase_admin -At -c 'select count(*) from public.account_suspensions')"
q() { # name, query; readers are always confirmed and not suspended (first 200 members)
  cat > "$root/$1.sql" <<SQL
\set m random(1,200)
begin;
select set_config('request.jwt.claim.sub','a'||lpad(to_hex(:m::int),7,'0')||'-0000-4000-8000-000000000000',true);
$2
commit;
SQL
}
C="l.kind='marketplace' and l.status='active'"
sel="select l.*,(select to_jsonb(d) from public.marketplace_details d where d.listing_id=l.id) from public.listings l where"
q browse "$sel $C order by l.created_at desc,l.id limit 25;"
q page_5 "$sel $C order by l.created_at desc,l.id limit 121;"
q search_common "$sel $C and l.title ilike '%fahrrad%' order by l.created_at desc,l.id limit 25;"
q search_nothing "$sel $C and l.title ilike '%zzzz%' order by l.created_at desc,l.id limit 25;"
# R-16 assistant search: any of up to five title fragments, 24 rows read, ranked in the function.
q search_fragments "$sel $C and (l.title ilike '%hell%' or l.title ilike '%lese%' or l.title ilike '%schreibtis%') order by l.created_at desc,l.id limit 24;"
# My listings (every status) for the signed-in member.
# R-18: the same catalogue reads filtering on kind_key (text, leakproof) instead of the kind enum.
if [ "${RULES:-new}" = new ] && sql_as supabase_admin -At -c "select 1 from pg_attribute where attrelid='public.listings'::regclass and attname='kind_key'" | grep -q 1; then
  K="l.kind_key='marketplace' and l.status='active'"
  q browse_key "$sel $K order by l.created_at desc,l.id limit 25;"
  q page_5_key "$sel $K order by l.created_at desc,l.id limit 121;"
  q search_common_key "$sel $K and l.title ilike '%fahrrad%' order by l.created_at desc,l.id limit 25;"
  q search_nothing_key "$sel $K and l.title ilike '%zzzz%' order by l.created_at desc,l.id limit 25;"
fi
q own "$sel l.kind='marketplace' and l.owner_id = (select auth.uid()) order by l.created_at desc,l.id limit 25;"
q groups "select id,owner_id,name,description,city,topic,created_at,updated_at,audience from public.student_groups order by created_at desc,id limit 25;"
q directory "select id,display_name,city,bio from public.profiles where is_discoverable and display_name ilike '%zzzz%' order by display_name,id limit 25;"
pm=$(head -1 "$root/data/postmaster.pid"); cpu() { awk '{print $16+$17}' "/proc/$pm/stat"; }
printf '%-16s %8s %8s %8s %8s %7s %8s %9s %10s\n' query req/s p50_ms p95_ms p99_ms errors cpu_s/s ms_cpu/rq mem_MB
run() { # name, pgbench -f arguments
  local n="$1"; shift; rm -f "$root"/l.*; local c0; c0=$(cpu)
  (cd "$root" && pgbench "postgresql:///gismate?host=$root&port=$port&user=authenticated" -n -M prepared "$@" -c "$clients" -j 2 -T "$secs" -l --log-prefix=l > "$n.out" 2>&1) & local job=$!
  sleep $((secs / 2)); local mem; mem=$(for p in $(pgrep -P "$pm"); do grep -h RssAnon "/proc/$p/status" 2>/dev/null; done | awk '{s+=$2} END{printf "%.0f",s/1024}' || true)
  wait $job || true; sleep 0.3
  cat "$root"/l.* 2>/dev/null | awk '{print $3/1000}' | sort -n > "$root/t"
  awk -v n="$n" -v s="$secs" -v f="$(grep -c 'ERROR' "$root/$n.out" || true)" -v c="$(($(cpu) - c0))" -v mem="$mem" '{a[NR]=$1} END{if(!NR){print n,"no results";exit 1} printf "%-16s %8.0f %8.1f %8.1f %8.1f %7s %8.2f %9.1f %10s\n",n,NR/s,a[int(NR*.5)+1],a[int(NR*.95)+1],a[int(NR*.99)+1],f,c/100/s,c*10/NR,mem}' "$root/t" || head -5 "$root/$n.out"
}
for n in ${QUERIES:-browse page_5 search_common search_nothing search_fragments own groups directory}; do run $n -f "$root/$n.sql"; done
[ -n "${QUERIES:-}" ] || run mixed -f "$root/browse.sql@5" -f "$root/search_common.sql@3" -f "$root/search_nothing.sql@1" -f "$root/directory.sql@1" -f "$root/groups.sql@1"
[ -n "${EXPLAIN:-}" ] && sql_as authenticated -c "begin" -c "select set_config('request.jwt.claim.sub','a0000005-0000-4000-8000-000000000000',true)" -c "explain (analyze,costs off,buffers) $(sed -n 4p "$root/$EXPLAIN.sql")" || true
