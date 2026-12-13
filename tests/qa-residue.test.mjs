import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { buildResidueSql, newManifest } from '../scripts/qa-accounts.mjs';

const manifest = newManifest('res1');
const [a, b] = manifest.accounts;
const stranger = '0b4f0a5e-7c1d-4e2b-9a3f-123456789abc';

async function schema() {
  const db = new PGlite();
  await db.exec(`
    create schema private; create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text);
    create table public.listings (id uuid primary key, owner_id uuid, title text);
    create table public.groups (id uuid primary key, member_ids uuid[]);
    create table private.audit (id bigserial primary key, payload jsonb);
    create table storage.objects (id uuid primary key, name text, owner_id text);
    create table private.suspended_identities (email_sha256 text primary key);
    create table public.unrelated (n int);`);
  return db;
}
const fingerprint = e => createHash('sha256').update(e.trim().toLowerCase(), 'utf8').digest('hex');
const run = async db => (await db.query(buildResidueSql(manifest))).rows[0];

test('residue check: an empty store reports zero references and still counts the columns it checked', async () => {
  const r = await run(await schema());
  assert.equal(r.cells_with_references, 0);
  assert.deepEqual(r.references, []);
  assert.equal(r.columns_checked, 12, 'uuid, uuid[], text and jsonb columns in all four schemas; int columns ignored');
});

test('residue check: finds every kind of reference to the exact manifest UUIDs and nothing else', async () => {
  const db = await schema();
  await db.exec(`
    insert into auth.users values ('${a.id}', 'x'), ('${stranger}', 'y');
    insert into public.listings values (gen_random_uuid(), '${b.id}', 'QA listing'), (gen_random_uuid(), '${stranger}', 'other');
    insert into public.groups values (gen_random_uuid(), array['${stranger}'::uuid, '${a.id}'::uuid]);
    insert into private.audit (payload) values ('{"actor": "${b.id.toUpperCase()}"}'), ('{"actor": "${stranger}"}');
    insert into storage.objects values (gen_random_uuid(), '${a.id}/photo.jpg', null);
    insert into private.suspended_identities values ('${fingerprint(manifest.accounts[2].email)}'), ('${fingerprint('someone@else.example')}');`);
  const r = await run(db);
  const cells = r.references.map(x => `${x.schema}.${x.table}.${x.column}=${x.rows}`).sort();
  assert.deepEqual(cells, ['auth.users.id=1', 'private.audit.payload=1', 'private.suspended_identities.email_sha256=1',
    'public.groups.member_ids=1', 'public.listings.owner_id=1', 'storage.objects.name=1'],
    'uppercase ids in JSON, path prefixes and a suspended email fingerprint are found; the strangers are not');
  await db.exec(`delete from auth.users where id = '${a.id}'; delete from public.listings where owner_id = '${b.id}';
    delete from public.groups; delete from private.audit where payload->>'actor' <> '${stranger}'; delete from storage.objects;
    delete from private.suspended_identities where email_sha256 = '${fingerprint(manifest.accounts[2].email)}';`);
  assert.equal((await run(db)).cells_with_references, 0, 'zero after removal, although the stranger rows remain');
});

test('residue check: a table the session cannot read fails the whole check instead of passing by omission', async () => {
  const db = await schema();
  await db.exec(`create role qa_reader; grant usage on schema public, private, auth, storage to qa_reader;
    grant select on all tables in schema public, auth, storage to qa_reader; set role qa_reader;`);
  await assert.rejects(run(db), /permission denied/);
});

test('residue check: read-only, carries no secrets, and refuses a mismatched run or a tampered manifest', () => {
  const sql = buildResidueSql(manifest);
  const body = sql.replace(/^--.*$/gm, '');
  assert.doesNotMatch(body, /\b(insert|update|delete|drop|alter|create|grant|revoke|truncate)\b/i, 'no write or DDL statement');
  for (const acct of manifest.accounts) {
    assert.ok(sql.includes(acct.id));
    assert.ok(!sql.includes(acct.password), 'passwords never appear');
    assert.ok(!sql.includes(acct.email), 'nothing is matched by email');
  }
  assert.throws(() => buildResidueSql(manifest, 'other1'), /run mismatch/);
  const bad = structuredClone(manifest); bad.accounts[0].id = "x'; drop table auth.users; --";
  assert.throws(() => buildResidueSql(bad), /invalid or duplicate/);
});

test('bounded varchar columns and arrays count every referencing cell', async t => {
  const db = await schema(); t.after(() => db.close());
  await db.exec(`create table auth.refs (ref varchar(255), tags varchar(64)[]);
    insert into auth.refs values ('${a.id}', array['${b.id}']), ('${b.id}', null);`);
  const result = await run(db);
  assert.equal(result.columns_checked, 14);
  assert.equal(result.unchecked_columns, 0);
  assert.equal(result.cells_with_references, 3);
  assert.equal(result.references.length, 2);
});

test('RLS-filtered reads cannot certify zero residue', async t => {
  const db = await schema(); t.after(() => db.close());
  await db.exec(`insert into auth.users values ('${a.id}', 'test');
    alter table auth.users enable row level security;
    create role qa_filtered;
    grant usage on schema public, private, auth, storage to qa_filtered;
    grant select on all tables in schema public, private, auth, storage to qa_filtered;
    set role qa_filtered;`);
  const result = await run(db);
  assert.equal(result.unchecked_columns, 2);
  assert.equal(result.cells_with_references, null);
});
