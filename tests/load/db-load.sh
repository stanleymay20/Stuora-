#!/usr/bin/env bash
# Database load test: the app's own read queries, as signed-in members, through the real
# policies, against an ISOLATED throwaway cluster with synthetic rows. Measures the database
# only: no network, Auth, PostgREST or Edge Functions. Never point it at a hosted project.
#   tests/load/db-load.sh [clients=20] [seconds=20]
source "$(dirname "$0")/../concurrency/cluster.sh"
clients="${1:-20}"; secs="${2:-20}"; M="${MEMBERS:-5000}"; L="${LISTINGS:-20000}"
start_cluster
sql_as supabase_admin -v M="$M" -v L="$L" <<'SQL'
set session_replication_role = replica;
create function pg_temp.u(n bigint, k text) returns uuid language sql immutable as $$ select (k||lpad(to_hex(n),7,'0')||'-0000-4000-8000-000000000000')::uuid $$;
insert into auth.users(id,email,email_confirmed_at) select pg_temp.u(g,'a'),'load'||g||'@example.invalid',now() from generate_series(1,:M) g;
insert into public.profiles(id,display_name,city,is_discoverable,discoverable_consented_at) select pg_temp.u(g,'a'),'Member '||g,'Berlin',true,now() from generate_series(1,:M) g;
insert into public.listings(id,owner_id,kind,status,title,city,price_cents,created_at)
 select pg_temp.u(g,'b'),pg_temp.u(1+g%:M,'a'),(case when g%5<3 then 'marketplace' else 'housing' end)::public.listing_kind,'active',
  (array['Desk','Bike','Lamp','Room','Chair','Sofa','Books'])[1+g%7]||' '||g,(array['Berlin','Potsdam','Hamburg','München'])[1+g%4],g%90000,now()-g*interval '1 minute' from generate_series(1,:L) g;
insert into public.marketplace_details(listing_id) select id from public.listings where kind='marketplace';
insert into public.housing_details(listing_id,housing_type,rent_cents) select id,'room',price_cents from public.listings where kind='housing';
insert into public.conversations(id,creator_id,title) select pg_temp.u(g,'c'),pg_temp.u(1+g%:M,'a'),'Chat '||g from generate_series(1,:M*2) g;
insert into public.conversation_members(conversation_id,user_id) select pg_temp.u(g,'c'),pg_temp.u(1+g%:M,'a') from generate_series(1,:M*2) g union select pg_temp.u(g,'c'),pg_temp.u(1+(g*7+3)%:M,'a') from generate_series(1,:M*2) g;
insert into public.messages(conversation_id,sender_id,body,created_at) select pg_temp.u(g,'c'),pg_temp.u(1+g%:M,'a'),'Hello '||k,now()-k*interval '1 minute' from generate_series(1,:M*2) g, generate_series(1,10) k;
insert into public.student_groups(id,owner_id,name,city,topic) select pg_temp.u(g,'d'),pg_temp.u(g,'a'),'Group '||g,'Berlin','Study' from generate_series(1,300) g;
insert into public.student_group_members(group_id,user_id) select pg_temp.u(g,'d'),pg_temp.u(1+(g*13+k*17)%:M,'a') from generate_series(1,300) g, generate_series(1,50) k on conflict do nothing;
insert into public.student_group_messages(group_id,author_id,body,created_at) select pg_temp.u(g,'d'),pg_temp.u(g,'a'),'Post '||k,now()-k*interval '1 minute' from generate_series(1,300) g, generate_series(1,100) k;
analyze;
SQL
q() { # name, query
  cat > "$root/$1.sql" <<SQL
\set m random(1,$M)
begin;
select set_config('request.jwt.claim.sub','a'||lpad(to_hex(:m::int),7,'0')||'-0000-4000-8000-000000000000',true);
$2
commit;
SQL
}
C="l.kind='marketplace' and l.status='active'"
sel="select l.*,(select to_jsonb(d) from public.marketplace_details d where d.listing_id=l.id) from public.listings l where"
q browse "$sel $C order by l.created_at desc,l.id limit 21;"
q search_common "$sel $C and l.title ilike '%desk%' order by l.created_at desc,l.id limit 21;"
q search_nothing "$sel $C and l.title ilike '%zzzz%' order by l.created_at desc,l.id limit 21;"
q city "$sel $C and l.city ilike '%Potsdam%' order by l.created_at desc,l.id limit 21;"
q conversations "select id,title,created_at from public.conversations order by created_at desc,id limit 50;"
q messages "select id,conversation_id,sender_id,body,created_at from public.messages where conversation_id=('c'||lpad(to_hex((:m-1)::int),7,'0')||'-0000-4000-8000-000000000000')::uuid order by created_at desc,id desc limit 51;"
q groups "select id,owner_id,name,description,city,topic,created_at,updated_at,audience from public.student_groups order by created_at desc,id limit 21;"
q directory "select id,display_name,city,bio from public.profiles where is_discoverable and display_name ilike '%zzzz%' order by display_name,id limit 21;"
printf '%-16s %9s %9s %9s %9s %7s\n' query req/s p50_ms p95_ms p99_ms errors
for n in browse search_common search_nothing city conversations messages groups directory; do
  (cd "$root" && rm -f l.* && pgbench "postgresql:///gismate?host=$root&port=$port&user=authenticated" -n -M prepared -f "$root/$n.sql" -c "$clients" -j 2 -T "$secs" -l --log-prefix=l > "$n.out" 2>&1) || true
  cat "$root"/l.* 2>/dev/null | awk '{print $3/1000}' | sort -n > "$root/t" || head -3 "$root/$n.out"
  awk -v n="$n" -v s="$secs" -v f="$(grep -c 'ERROR' "$root/$n.out" || true)" '{a[NR]=$1} END{if(!NR){print n,"no results";exit 1} printf "%-16s %9.0f %9.1f %9.1f %9.1f %7s\n",n,NR/s,a[int(NR*.5)+1],a[int(NR*.95)+1],a[int(NR*.99)+1],f}' "$root/t" || head -3 "$root/$n.out"
done
[ -n "${EXPLAIN:-}" ] && sql_as authenticated -c "begin" -c "select set_config('request.jwt.claim.sub','a0000005-0000-4000-8000-000000000000',true)" -c "explain (analyze,costs off,buffers) $(sed -n 4p "$root/$EXPLAIN.sql")" || true
