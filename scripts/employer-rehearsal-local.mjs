// Dry-runs the Phase A rehearsal against a local database equivalent to staging.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
const t=readFileSync('tests/database-gismate.test.mjs','utf8'); const boot=t.slice(t.indexOf('await db.exec(`')+15);
const db=new PGlite(); await db.exec(boot.slice(0,boot.indexOf('`);')));
const dir='supabase/migrations/';
for (const f of readdirSync(dir).filter(f=>f.endsWith('.sql') && f<='20261212071000_cover_foreign_keys.sql').sort()) await db.exec(readFileSync(dir+f,'utf8'));
await db.exec(`create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key); insert into supabase_migrations.schema_migrations select g::text from generate_series(1,59) g;
 insert into auth.users(id,email,email_confirmed_at) values ('00000000-0000-4000-8000-0000000000ad','owner@owner.example',now());
 insert into private.platform_admins(user_id) values ('00000000-0000-4000-8000-0000000000ad');`);
await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000ad',false); insert into public.profiles(id,display_name,city) values ('00000000-0000-4000-8000-0000000000ad','Owner','Berlin'); reset role;`);
const before=(await db.query("select count(*)::int n from pg_trigger where tgrelid='auth.users'::regclass")).rows[0].n;
try { await db.exec(readFileSync(process.argv[2] ?? '.local/rehearsal.sql','utf8')); console.log('NO EXCEPTION (unexpected)'); }
catch(e){ console.log(e.message.slice(0,4000)); }
const after=(await db.query("select count(*)::int n, (select to_regclass('private.employer_requests')::text) t, (select count(*)::int from auth.users) u from pg_trigger where tgrelid='auth.users'::regclass")).rows[0];
console.log('persisted after statement:', JSON.stringify({auth_triggers_before:before, ...after}));
