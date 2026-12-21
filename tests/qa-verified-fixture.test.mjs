// R-12 live-test fixture: one QA member becomes a verified student for a few hours through a
// synthetic .invalid domain; nobody else changes, and removal leaves nothing behind.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { buildCreateSql, newManifest } from '../scripts/qa-accounts.mjs';
import { buildVerifiedFixtureRemovalSql, buildVerifiedFixtureResidueSql, buildVerifiedFixtureSql, fixtureNames, STAGING_SYSTEM_IDENTIFIER } from '../scripts/qa-verified-fixture.mjs';

const fakeHash = p => '$2a$10$' + Buffer.from(p).toString('base64').padEnd(53, 'x').slice(0, 53);
async function stagingLike() {
  const t = readFileSync(new URL('./database-gismate.test.mjs', import.meta.url), 'utf8');
  const boot = t.slice(t.indexOf('await db.exec(`') + 15);
  const db = new PGlite();
  await db.exec(boot.slice(0, boot.indexOf('`);')));
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql') && !f.startsWith('20261212121000')).sort())
    await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  await db.exec(`alter table auth.users add column if not exists instance_id uuid, add column if not exists aud text, add column if not exists role text,
    add column if not exists encrypted_password text, add column if not exists raw_app_meta_data jsonb, add column if not exists raw_user_meta_data jsonb,
    add column if not exists created_at timestamptz, add column if not exists updated_at timestamptz, add column if not exists confirmation_token text,
    add column if not exists recovery_token text, add column if not exists email_change_token_new text, add column if not exists email_change text,
    add column if not exists email_change_token_current text, add column if not exists reauthentication_token text, add column if not exists phone_change text,
    add column if not exists phone_change_token text;
    create table if not exists auth.identities (id uuid primary key, user_id uuid references auth.users(id) on delete cascade, provider_id text, provider text,
      identity_data jsonb, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);`);
  return db;
}
const n = async (db, sql, args) => (await db.query(sql, args)).rows[0].n;
const verified = (db, m) => db.query(`select u.raw_user_meta_data->>'qa_role' r from auth.users u where u.id = any($1::uuid[]) and private.is_verified_student(u.id) order by 1`, [m.accounts.map(a => a.id)]).then(r => r.rows.map(x => x.r));
const residue = async (db, m) => (await db.query(buildVerifiedFixtureResidueSql(m))).rows[0];
// Tests never connect to staging. Substitute only the server-identity read in
// the generated SQL, exercising both the match and refusal cases locally.
const localSql = (sql, matching = true) => {
  const read = 'select system_identifier::text from pg_catalog.pg_control_system()';
  assert.ok(sql.includes(read), 'write must have an identity guard');
  return sql.replace(read, `select '${matching ? STAGING_SYSTEM_IDENTIFIER : '0'}'::text`);
};
const create = (db, m, role, hours) => db.exec(localSql(buildVerifiedFixtureSql(m, role, hours)));
const remove = (db, m) => db.exec(localSql(buildVerifiedFixtureRemovalSql(m)));

test('R-12 fixture: exactly the chosen QA member becomes verified, through a .invalid domain, for at most the requested hours', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('rtwelve');
  await db.exec(buildCreateSql(m, fakeHash));
  await db.exec(`insert into public.institutions(name,country_code) values ('Echte Hochschule','DE')`);
  const users = await n(db, 'select count(*)::int n from auth.users');
  await create(db, m, 'member_b', 2);
  assert.deepEqual(await verified(db, m), ['member_b']);
  assert.equal(await n(db, 'select count(*)::int n from auth.users'), users, 'no account created');
  assert.match(fixtureNames('rtwelve').domain, /\.invalid$/);
  const left = await n(db, `select extract(epoch from expires_at - now())::int n from public.student_affiliations where domain = $1`, [fixtureNames('rtwelve').domain]);
  assert.ok(left > 7000 && left <= 7200, `expires in ${left}s`);
  await assert.rejects(create(db, m, 'member_a', 2), /already exists/); await db.exec('rollback');
  // It lapses by itself.
  await db.exec(`update public.student_affiliations set verified_at = now() - interval '3 hours', expires_at = now() - interval '1 second' where domain = '${fixtureNames('rtwelve').domain}'`);
  assert.deepEqual(await verified(db, m), []);
});

test('R-12 fixture: refused for staff, for an account outside the run, and for bad durations', async t => {
  assert.throws(() => buildVerifiedFixtureSql(newManifest('rbad'), 'moderator'), /Role must be/);
  assert.throws(() => buildVerifiedFixtureSql(newManifest('rbad'), 'employer_approved'), /Role must be/);
  for (const h of [0, 5, 1.5]) assert.throws(() => buildVerifiedFixtureSql(newManifest('rbad'), 'member_b', h), /Hours/);
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('rother');
  await db.exec(buildCreateSql(m, fakeHash));
  // Metadata of another run: refused, nothing written.
  const b = m.accounts.find(a => a.key === 'member_b').id;
  await db.exec(`update auth.users set raw_user_meta_data = jsonb_set(raw_user_meta_data, '{qa_run}', '"elsewhere"') where id = '${b}'`);
  await assert.rejects(create(db, m, 'member_b'), /not this run/); await db.exec('rollback');
  assert.deepEqual(await residue(db, m), { affiliations: 0, domains: 0, institutions: 0 });
  // A member who has staff rights is refused too.
  const c = m.accounts.find(a => a.key === 'member_c').id;
  await db.exec(`insert into public.moderators(user_id) values ('${c}')`);
  await assert.rejects(create(db, m, 'member_c'), /staff rights/); await db.exec('rollback');
  assert.deepEqual(await residue(db, m), { affiliations: 0, domains: 0, institutions: 0 });
});

test('R-12 fixture: removal deletes only its own rows, works twice and after the accounts are gone', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('rremove');
  await db.exec(buildCreateSql(m, fakeHash));
  await db.exec(`insert into public.institutions(name,country_code) values ('Echte Hochschule','DE');
    insert into public.institution_email_domains(domain, institution_id, policy) select 'echte-hochschule.example', id, 'students' from public.institutions where name = 'Echte Hochschule'`);
  await create(db, m, 'member_a', 1);
  assert.deepEqual(await residue(db, m), { affiliations: 1, domains: 1, institutions: 1 });
  await remove(db, m);
  assert.deepEqual(await residue(db, m), { affiliations: 0, domains: 0, institutions: 0 });
  assert.deepEqual(await verified(db, m), []);
  await remove(db, m);
  assert.equal(await n(db, `select count(*)::int n from public.institution_email_domains where domain = 'echte-hochschule.example'`), 1, 'real institution untouched');
  // Accounts deleted first: the affiliation goes with the profile, removal still clears the rest.
  await create(db, m, 'member_b', 1);
  await db.query('delete from auth.users where id = any($1::uuid[])', [m.accounts.map(a => a.id)]);
  assert.equal((await residue(db, m)).affiliations, 0);
  await remove(db, m);
  assert.deepEqual(await residue(db, m), { affiliations: 0, domains: 0, institutions: 0 });
});

test('R-12 fixture refuses mismatched target and name collisions without deleting existing rows', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('rguard');
  await db.exec(buildCreateSql(m, fakeHash));
  await assert.rejects(db.exec(localSql(buildVerifiedFixtureSql(m, 'member_a'), false)), /not stuora-staging/);
  await db.exec('rollback');
  await assert.rejects(db.exec(localSql(buildVerifiedFixtureRemovalSql(m), false)), /not stuora-staging/);
  await db.exec('rollback');
  assert.deepEqual(await residue(db, m), { affiliations: 0, domains: 0, institutions: 0 });
  const a = m.accounts.find(a => a.key === 'member_a');
  await db.query('update auth.users set email=$1 where id=$2', ['changed@example.invalid', a.id]);
  await assert.rejects(create(db, m, 'member_a'), /not this run/);
  await db.exec('rollback');
  await db.query('update auth.users set email=$1 where id=$2', [a.email, a.id]);
  const names = fixtureNames(m.run);
  await db.query('insert into public.institutions(name,country_code) values ($1,$2)', [names.institution, 'DE']);
  await assert.rejects(create(db, m, 'member_a'), /already exists/);
  await db.exec('rollback');
  await assert.rejects(remove(db, m), /conflicting or non-fixture rows/);
  await db.exec('rollback');
  assert.equal(await n(db, 'select count(*)::int n from public.institutions where name=$1', [names.institution]), 1);
});
