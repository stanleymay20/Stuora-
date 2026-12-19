// Independent test contributed by Codex (2026-12-13); error-text patterns adapted to this implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

test('QA cleanup protects admins, rejects role drift and ignores matching email addresses', async t => {
  const cwd = mkdtempSync(tmpdir() + '/qa63-');
  t.after(() => rmSync(cwd, {force:true, recursive:true}));
  mkdirSync(cwd+'/.local');
  const accounts = ['member_a','member_b','member_c','moderator','employer_applicant','employer_approved'].map((key,i) => ({
    key, id: randomUUID(), email: i<4 ? 'qa-'+key.replace('_','-')+'-demo@qa.gismate.invalid' :
      'hr@qa-'+(i===4?'applicant':'employer')+'-demo.example'
  }));
  writeFileSync(cwd+'/.local/qa-accounts-demo.json', JSON.stringify({run:'demo',accounts}));
  execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/qa-accounts.mjs',import.meta.url)),'cleanup','demo'],{cwd});
  const sql = readFileSync(cwd+'/.local/qa-cleanup-demo.sql','utf8');
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create schema auth; create schema private;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create table private.platform_admins(user_id uuid); create table public.moderators(user_id uuid);
    create table private.service_request_windows(scope text, scope_key text, primary key (scope, scope_key));
    create table private.listing_photo_attempt_windows(scope text, scope_key text, primary key (scope, scope_key));
    insert into auth.users values(gen_random_uuid(),'other-demo@qa.gismate.invalid','{}');`);
  for (const a of accounts.slice(1)) await db.query('insert into auth.users values ($1,$2,$3)',[a.id,'changed-'+a.email,JSON.stringify({qa_run:'demo',qa_role:a.key})]);
  await db.query('insert into private.platform_admins values ($1)',[accounts[1].id]);
  await assert.rejects(db.exec(sql), /platform administrator|identity mismatch/);
  await db.exec("rollback; delete from private.platform_admins; update auth.users set raw_user_meta_data='{}' where raw_user_meta_data->>'qa_role'='moderator'");
  await assert.rejects(db.exec(sql), /identity mismatch/);
  await db.exec(`rollback; update auth.users set raw_user_meta_data='{"qa_run":"demo","qa_role":"moderator"}' where id='${accounts[3].id}'`);
  for (const a of accounts.slice(1)) await db.query("insert into private.service_request_windows values ('ai_student_day',$1)",[a.id]);
  await db.exec("insert into private.service_request_windows values ('ai_global_day','all')");
  await db.exec(sql);
  assert.deepEqual((await db.query('select scope_key from private.service_request_windows')).rows,[{scope_key:'all'}]);
  await db.exec("delete from private.service_request_windows");
  assert.deepEqual((await db.query('select email from auth.users')).rows,[{email:'other-demo@qa.gismate.invalid'}]);
  assert.equal((await db.query('select count(*)::int n from private.service_request_windows')).rows[0].n, 0);
});
