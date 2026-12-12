import { PGlite } from '@electric-sql/pglite';
const db = new PGlite();
await db.exec(`create role supabase_auth_admin; create role app_postgres;
 create schema auth; create table auth.users(id uuid primary key, email text);
 alter table auth.users owner to supabase_auth_admin;
 grant usage on schema auth to app_postgres; grant select, trigger on auth.users to app_postgres;
 create schema private authorization app_postgres;`);
await db.exec(`set role app_postgres;
 create function private.f() returns trigger language plpgsql as $$ begin return new; end $$;
 create trigger t after update on auth.users for each row execute function private.f();`);
console.log('create trigger as non-owner with TRIGGER privilege: OK');
try { await db.exec('drop trigger t on auth.users'); console.log('drop trigger: OK'); }
catch (e) { console.log('drop trigger as non-owner:', e.code, e.message); }
try { await db.exec('drop function private.f()'); console.log('drop function: OK'); }
catch (e) { console.log('drop function while trigger exists:', e.code, e.message); }
try { await db.exec('create or replace function private.f() returns trigger language plpgsql as $$ begin return new; end $$'); console.log('replace function body as its owner: OK'); }
catch (e) { console.log('replace:', e.message); }
