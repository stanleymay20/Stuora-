// Reproduces Supabase ownership of auth.users (owner supabase_auth_admin; the
// migration role holds only TRIGGER) and runs the employer trigger lifecycle
// exactly as the migration and rollback do: install, roll back, reinstall.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
const up = readFileSync(new URL('../supabase/migrations/20261212120000_employer_review.sql', import.meta.url), 'utf8');
const down = readFileSync(new URL('../supabase/rollback/20261212120000_employer_review.down.sql', import.meta.url), 'utf8');
const pick = (sql, start, end) => { const i = sql.indexOf(start); return sql.slice(i, sql.indexOf(end, i) + end.length); };
// Only the auth.users parts: the trigger function, its revoke and the guarded trigger block.
const installFn = pick(up, 'create or replace function private.end_employer_access()', 'end $$;');
const installTrigger = pick(up, 'do $$\nbegin\n  if not exists (select 1 from pg_catalog.pg_trigger', 'end $$;');
const rollbackFn = pick(down, 'create or replace function private.end_employer_access()', 'end $$;');
const db = new PGlite();
await db.exec(`create role supabase_auth_admin; create role app_postgres;
 create schema auth; create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
 alter table auth.users owner to supabase_auth_admin;
 grant usage on schema auth to app_postgres; grant select, trigger on auth.users to app_postgres;
 create schema private authorization app_postgres;
 create table private.employer_requests(applicant uuid primary key, state text, decided timestamptz, reviewer uuid);
 alter table private.employer_requests owner to app_postgres;
 insert into auth.users values ('00000000-0000-4000-8000-000000000001','a@corp.example',now());`);
const step = async (label, sql) => {
  try { await db.exec(sql); console.log('OK  ', label); }
  catch (e) { console.log('FAIL', label, e.code, e.message); process.exitCode = 1; }
};
const count = async () => (await db.query("select count(*)::int n from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal")).rows[0].n;
await db.exec('set role app_postgres');
await step('install function', installFn);
await step('install trigger', installTrigger);
console.log('     triggers on auth.users:', await count());
await step('drop trigger as non-owner (expected FAIL 42501)', 'drop trigger employer_address_changed on auth.users');
process.exitCode = 0;
await step('rollback: neutralise function', rollbackFn);
await step('reinstall function', installFn);
await step('reinstall trigger (guarded)', installTrigger);
console.log('     triggers on auth.users after reinstall:', await count());
await db.exec("insert into private.employer_requests values ('00000000-0000-4000-8000-000000000001','approved',null,null)");
await db.exec('reset role');
await db.exec("update auth.users set email='b@corp.example'");
console.log('     state after email change:', (await db.query('select state from private.employer_requests')).rows[0].state);
