import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, chmodSync, statSync, symlinkSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { assertRun, buildCleanupSql, buildCreateSql, buildForgetWindowsSql, newManifest, secureDir, validateManifest, writeSecretFile } from '../scripts/qa-accounts.mjs';

const fakeHash = p => '$2a$10$' + Buffer.from(p).toString('base64').padEnd(53, 'x').slice(0, 53);
const mode = p => statSync(p).mode & 0o777;

test('QA secrets: .local is ignored by the repository itself, not only by a local exclude', () => {
  for (const f of ['.local/qa-accounts-run1.json', '.local/qa-accounts-run1.sql', '.local/qa-cleanup-run1.sql']) {
    const out = execFileSync('git', ['check-ignore', '-v', '--no-index', f], { encoding: 'utf8' });
    assert.match(out, /^\.gitignore:\d+:\/\.local\//, f);
  }
});

test('QA secrets: directory 0700, files 0600, exclusive creation, symlinked directory refused', () => {
  const base = mkdtempSync(join(tmpdir(), 'qa-'));
  const dir = join(base, '.local');
  mkdirSync(dir, { mode: 0o755 }); chmodSync(dir, 0o755);
  secureDir(dir);
  assert.equal(mode(dir), 0o700, 'existing loose directory is tightened');
  const f = join(dir, 'qa-accounts-abcd.json');
  writeSecretFile(f, '{}');
  assert.equal(mode(f), 0o600);
  assert.throws(() => writeSecretFile(f, 'overwrite'), /EEXIST/);
  assert.equal(readFileSync(f, 'utf8'), '{}', 'never overwritten');
  const link = join(base, 'link');
  symlinkSync(dir, link);
  assert.throws(() => secureDir(link), /real directory/);
});

test('QA manifest: run ids, roles and UUIDs are validated', () => {
  for (const bad of ['', 'ABC1', 'a', 'run-1', 'x'.repeat(13), "a'b1"]) assert.throws(() => assertRun(bad));
  const m = newManifest('abcd');
  assert.equal(validateManifest(m), m);
  assert.throws(() => validateManifest({ ...m, accounts: m.accounts.slice(1) }), /number/);
  assert.throws(() => validateManifest({ ...m, accounts: [...m.accounts.slice(1), { ...m.accounts[1] }] }), /duplicate|incomplete/);
  assert.throws(() => validateManifest({ ...m, accounts: m.accounts.map((a, i) => i ? a : { ...a, key: 'admin' }) }), /unknown role/);
  assert.throws(() => validateManifest({ ...m, accounts: m.accounts.map((a, i) => i ? a : { ...a, id: "x' or 1=1 --" }) }), /invalid/);
  assert.throws(() => validateManifest({ ...m, accounts: m.accounts.map((a, i) => i ? a : { ...a, email: 'someone@real.example' }) }), /does not match/);
  assert.throws(() => buildCleanupSql(m, 'zzzz'), /run mismatch/);
  assert.throws(() => buildCleanupSql(m, 'BAD!'), /Run id/);
  const sql = buildCreateSql(m, fakeHash);
  for (const a of m.accounts) assert.ok(!sql.includes(a.password), 'no password in SQL');
});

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
const present = (db, m) => n(db, 'select count(*)::int n from auth.users where id = any($1::uuid[])', [m.accounts.map(a => a.id)]);

test('QA accounts: create makes 6 labelled members, 1 moderator, no administrator or verified student, and refuses a rerun', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('runa');
  await db.exec(buildCreateSql(m, fakeHash));
  assert.equal(await present(db, m), 6);
  assert.equal(await n(db, `select count(*)::int n from auth.users u where u.id = any($1::uuid[]) and private.is_member(u.id)`, [m.accounts.map(a => a.id)]), 6);
  assert.equal(await n(db, `select count(*)::int n from auth.users u where u.id = any($1::uuid[]) and private.is_verified_student(u.id)`, [m.accounts.map(a => a.id)]), 0);
  assert.equal(await n(db, `select count(*)::int n from private.platform_admins where user_id = any($1::uuid[])`, [m.accounts.map(a => a.id)]), 0);
  assert.equal(await n(db, `select count(*)::int n from public.moderators where user_id = any($1::uuid[])`, [m.accounts.map(a => a.id)]), 1);
  await assert.rejects(db.exec(buildCreateSql(m, fakeHash)), /already exists/);
});

test('QA cleanup: deletes exact manifest UUIDs only; unrelated accounts with matching emails survive', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('runb');
  await db.exec(buildCreateSql(m, fakeHash));
  const other = newManifest('runc');
  await db.exec(buildCreateSql(other, fakeHash));
  // An unrelated, non-QA account whose address matches the old email pattern.
  await db.exec(`insert into auth.users(id,email,email_confirmed_at) values ('11111111-1111-4111-8111-111111111111','qa-member-a-runb@qa.gismate.invalid.example', now()),
                 ('22222222-2222-4222-8222-222222222222','hr@qa-employer-runb.example.org', now())`);
  const total = await n(db, 'select count(*)::int n from auth.users');
  await db.exec(buildCleanupSql(m));
  assert.equal(await present(db, m), 0);
  assert.equal(await present(db, other), 6, 'another QA run is untouched');
  assert.equal(await n(db, `select count(*)::int n from auth.users where id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')`), 2);
  assert.equal(await n(db, 'select count(*)::int n from auth.users'), total - 6);
});

test('QA cleanup: aborts without deleting anything if a manifest account is a platform administrator', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('rund');
  await db.exec(buildCreateSql(m, fakeHash));
  await db.exec('delete from private.platform_admins');           // the single-owner rule allows one admin
  await db.exec(`insert into private.platform_admins(user_id) values ('${m.accounts[0].id}')`);
  await assert.rejects(db.exec(buildCleanupSql(m)), /platform administrator/);
  await db.exec('rollback').catch(() => {});
  assert.equal(await present(db, m), 6);
});

test('QA cleanup: aborts on modified run or role metadata', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('rune');
  await db.exec(buildCreateSql(m, fakeHash));
  for (const patch of [`'{"qa_run":"rune","qa_role":"moderator"}'`, `'{"qa_run":"zzzz","qa_role":"member_a"}'`, `'{}'`, 'null']) {
    await db.exec(`update auth.users set raw_user_meta_data = ${patch} where id = '${m.accounts[0].id}'`);
    await assert.rejects(db.exec(buildCleanupSql(m)), /identity mismatch/, patch);
    await db.exec('rollback').catch(() => {});
    assert.equal(await present(db, m), 6, patch);
  }
});

test('QA cleanup: a changed email address is still cleaned up; partial cleanup is completed', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('runf');
  await db.exec(buildCreateSql(m, fakeHash));
  await db.exec(`update auth.users set email = 'renamed@elsewhere.example' where id = '${m.accounts[1].id}'`);
  await db.exec(`delete from public.moderators where user_id = '${m.accounts[3].id}'; delete from auth.users where id in ('${m.accounts[3].id}','${m.accounts[4].id}')`);
  const cleanup = await db.exec(buildCleanupSql(m));
  const result = cleanup.flatMap(step => step.rows).find(row => 'remaining' in row);
  assert.deepEqual({ ...result }, { qa_accounts_removed: 4, already_absent: 2, remaining: 0, rate_windows_removed: 0 });
  assert.equal(await present(db, m), 0);
  const again = (await db.exec(buildCleanupSql(m))).flatMap(step => step.rows).find(row => 'remaining' in row);
  assert.deepEqual({ ...again }, { qa_accounts_removed: 0, already_absent: 6, remaining: 0, rate_windows_removed: 0 }); // idempotent
  assert.equal(await present(db, m), 0);
});

test('QA cleanup CLI: end to end from a manifest file, exclusive output, nothing matched by email', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-cli-'));
  const m = newManifest('rung');
  mkdirSync(join(cwd, '.local'), { mode: 0o755 });
  writeSecretFile(join(cwd, '.local', 'qa-accounts-rung.json'), JSON.stringify(m));
  const script = new URL('../scripts/qa-accounts.mjs', import.meta.url).pathname;
  execFileSync(process.execPath, [script, 'cleanup', 'rung'], { cwd });
  assert.equal(mode(join(cwd, '.local')), 0o700);
  const out = join(cwd, '.local', 'qa-cleanup-rung.sql');
  assert.equal(mode(out), 0o600);
  const sql = readFileSync(out, 'utf8');
  assert.doesNotMatch(sql, /\blike\b/i, 'no email pattern matching');
  for (const a of m.accounts) assert.ok(sql.includes(a.id));
  assert.throws(() => execFileSync(process.execPath, [script, 'cleanup', 'rung'], { cwd, stdio: 'pipe' }), /EEXIST/);
  // A manifest saved under another run's file name is refused.
  writeSecretFile(join(cwd, '.local', 'qa-accounts-runh.json'), JSON.stringify(m));
  assert.throws(() => execFileSync(process.execPath, [script, 'cleanup', 'runh'], { cwd, stdio: 'pipe' }), /run mismatch/);
});

test('post-deletion scan reports surviving per-member quota references', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('quota1');
  const { buildResidueSql } = await import('../scripts/qa-accounts.mjs');
  await db.exec(buildCreateSql(m, fakeHash));
  assert.equal(await n(db, 'select public.consume_ai_request($1::uuid) n', [m.accounts[0].id]), true);
  await db.exec(buildCleanupSql(m));
  assert.equal(await present(db, m), 0);
  const r = (await db.query(buildResidueSql(m))).rows[0];
  const remaining = await n(db, 'select count(*)::int n from private.service_request_windows where scope_key=$1', [m.accounts[0].id]);
  assert.equal(r.references.find(x => x.table === 'service_request_windows' && x.column === 'scope_key')?.rows ?? 0, remaining);
  t.diagnostic('Remaining per-member quota rows after account cleanup: ' + remaining);
  assert.equal(remaining, 0, 'deletion removes the account\'s own quota windows (migration 20261213150000)');
  assert.equal(r.cells_with_references, 0);
  assert.equal(r.unchecked_columns, 0);
});

// --- Rate-limit windows of deleted accounts (migration 20261213150000) -------------
const MIG = '20261213150000_forget_deleted_rate_windows';
const UPSQL = readFileSync(new URL(`../supabase/migrations/${MIG}.sql`, import.meta.url), 'utf8');
const DOWNSQL = readFileSync(new URL(`../supabase/rollback/${MIG}.down.sql`, import.meta.url), 'utf8');
const windows = (db, table, key) => n(db, `select count(*)::int n from private.${table} where scope_key = $1`, [key]);
async function spend(db, id, listing) {
  assert.equal(await n(db, 'select public.consume_ai_request($1::uuid) n', [id]), true);
  assert.equal(await n(db, 'select public.consume_external_data_request($1::uuid) n', [id]), true);
  assert.equal(await n(db, 'select public.consume_account_deletion_attempt($1::uuid) n', [id]), true);
  assert.equal(await n(db, 'select public.consume_listing_photo_attempt($1::uuid, $2::uuid) n', [id, listing]), true);
}
async function insertListing(db, owner) {
  await db.exec("set session_replication_role = replica"); // insert a bare row without the publishing guards
  const id = (await db.query(`insert into public.listings (owner_id, kind, title, city, status, price_cents) values ($1, 'marketplace', 'QA test', 'Berlin', 'active', 100) returning id`, [owner])).rows[0].id;
  await db.exec("set session_replication_role = origin");
  return id;
}

test('rate windows: deleting an account removes exactly its own windows; other accounts and platform windows are untouched', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('rwin1'); await db.exec(buildCreateSql(m, fakeHash));
  const [a, b] = m.accounts.map(x => x.id);
  const la = await insertListing(db, a), lb = await insertListing(db, b);
  await spend(db, a, la); await spend(db, b, lb);
  const globalsBefore = (await db.query(`select scope, used from private.service_request_windows where scope_key = 'all'
    union all select scope, used from private.listing_photo_attempt_windows where scope_key = 'all' order by 1`)).rows;
  assert.equal(await windows(db, 'service_request_windows', a), 5);
  assert.equal(await windows(db, 'listing_photo_attempt_windows', a), 2);
  await db.exec(`delete from auth.users where id = '${a}'`);   // what delete-account's admin.deleteUser does
  assert.equal(await windows(db, 'service_request_windows', a), 0);
  assert.equal(await windows(db, 'listing_photo_attempt_windows', a), 0);
  assert.equal(await windows(db, 'service_request_windows', b), 5, 'another account keeps its windows');
  assert.equal(await windows(db, 'listing_photo_attempt_windows', b), 2);
  const globalsAfter = (await db.query(`select scope, used from private.service_request_windows where scope_key = 'all'
    union all select scope, used from private.listing_photo_attempt_windows where scope_key = 'all' order by 1`)).rows;
  assert.deepEqual(globalsAfter, globalsBefore, 'platform-wide budgets are unchanged');
  // a's listing went with the account (cascade) and so did its per-listing window; b's listing keeps its own
  assert.equal(await windows(db, 'listing_photo_attempt_windows', la), 0);
  assert.equal(await windows(db, 'listing_photo_attempt_windows', lb), 1);
  await db.exec(`delete from public.listings where id = '${lb}'`);
  assert.equal(await windows(db, 'listing_photo_attempt_windows', lb), 0, 'deleting a listing removes its per-listing window');
});

test('rate windows: a live account cannot reset its limits, and limits still bite', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('rwin2'); await db.exec(buildCreateSql(m, fakeHash));
  const a = m.accounts[0].id;
  for (let i = 0; i < 5; i++) assert.equal(await n(db, 'select public.consume_ai_request($1::uuid) n', [a]), true);
  assert.equal(await n(db, 'select public.consume_ai_request($1::uuid) n', [a]), false, '6th request in a minute refused');
  const exec = (await db.query(`select r.rolname, p.proname from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) r(rolname)
    where p.proname in ('forget_account_rate_windows', 'forget_listing_rate_windows') and has_function_privilege(r.rolname, p.oid, 'execute')`)).rows;
  assert.deepEqual(exec.filter(x => x.rolname !== 'service_role'), [], 'no client role can call the cleanup functions');
  await db.exec(`update auth.users set email = 'changed-' || email where id = '${a}'`);  // any non-delete change
  assert.equal(await n(db, 'select public.consume_ai_request($1::uuid) n', [a]), false, 'still limited: only deletion removes windows');
});

test('rate windows: every per-account scope in the migrations is covered, and the QA allowlist matches the migration', async () => {
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const all = readdirSync(dir).filter(f => f.endsWith('.sql')).map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  const used = (fn) => [...new Set([...all.matchAll(new RegExp(fn + "\\('([a-z_]+)',\\s*([^,]+),", 'g'))]
    .filter(x => !/^'all'$/.test(x[2].trim()) && !/p_listing/.test(x[2])).map(x => x[1]))].sort();
  const { ACCOUNT_RATE_SCOPES } = await import('../scripts/qa-accounts.mjs');
  assert.deepEqual(used('bump_service_window'), [...ACCOUNT_RATE_SCOPES.service_request_windows].sort());
  assert.deepEqual(used('bump_listing_photo_attempt'), [...ACCOUNT_RATE_SCOPES.listing_photo_attempt_windows].sort());
  for (const [table, scopes] of Object.entries(ACCOUNT_RATE_SCOPES)) {
    const clause = UPSQL.slice(UPSQL.indexOf(`delete from private.${table}`)).split(';')[0];
    assert.deepEqual([...clause.matchAll(/'([a-z_]+)'/g)].map(x => x[1]).sort(), [...scopes].sort(), table);
  }
});

test('rate windows: rollback keeps the auth trigger as a no-op; reinstall restores it; QA cleanup paths remove only the run\'s windows', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  await db.exec(DOWNSQL);
  const m = newManifest('rwin3'); await db.exec(buildCreateSql(m, fakeHash));
  const other = newManifest('rwin4'); await db.exec(buildCreateSql(other, fakeHash));
  const ids = m.accounts.map(a => a.id);
  for (const id of [ids[0], ids[1], other.accounts[0].id]) await spend(db, id, await insertListing(db, id));
  // forget-windows refuses while any manifest account exists, and removes nothing
  await assert.rejects(db.exec(buildForgetWindowsSql(m)), /still exists/);
  await db.exec('rollback');
  assert.equal(await windows(db, 'service_request_windows', ids[0]), 5);
  // preferred path (account deletion) with the trigger rolled back to a no-op: windows remain ...
  await db.exec(`delete from auth.users where id = '${ids[0]}'`);
  assert.equal(await windows(db, 'service_request_windows', ids[0]), 5, 'rolled back: no-op');
  // ... fallback cleanup removes the remaining accounts AND their windows ...
  await db.exec(buildCleanupSql(m));
  assert.equal(await windows(db, 'service_request_windows', ids[1]), 0);
  // ... and forget-windows clears the account deleted through the preferred path
  await db.exec(buildForgetWindowsSql(m));
  for (const id of ids) {
    assert.equal(await windows(db, 'service_request_windows', id), 0);
    assert.equal(await windows(db, 'listing_photo_attempt_windows', id), 0);
  }
  assert.equal(await windows(db, 'service_request_windows', other.accounts[0].id), 5, 'another run is untouched');
  assert.ok(await n(db, "select count(*)::int n from private.service_request_windows where scope_key = 'all'") > 0, 'platform windows kept');
  // reinstall: trigger present once, active again
  await db.exec(UPSQL);
  assert.equal(await n(db, "select count(*)::int n from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'account_rate_windows_forgotten'"), 1);
  await db.exec(`delete from auth.users where id = '${other.accounts[0].id}'`);
  assert.equal(await windows(db, 'service_request_windows', other.accounts[0].id), 0);
});

test('rate windows: reinstall refuses a tampered or disabled trigger', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  await db.exec('alter table auth.users disable trigger account_rate_windows_forgotten');
  await assert.rejects(db.exec(UPSQL), /not enabled/);
  await db.exec('rollback');
  await db.exec(`alter table auth.users enable trigger account_rate_windows_forgotten;
    drop trigger account_rate_windows_forgotten on auth.users;
    create trigger account_rate_windows_forgotten after delete on auth.users for each row when (false) execute function private.forget_account_rate_windows();`);
  await assert.rejects(db.exec(UPSQL), /unexpected definition/);
  await db.exec('rollback');
});

test('rate windows: late writes cannot recreate deleted account or listing counters', async t => {
  const db = await stagingLike(); t.after(() => db.close());
  const m = newManifest('late1'); await db.exec(buildCreateSql(m, fakeHash));
  const id = m.accounts[0].id;
  const listing = await insertListing(db, id);
  await spend(db, id, listing);
  await db.query('delete from auth.users where id=$1', [id]);
  const late = async (sql, key) => assert.rejects(db.query(sql, [key]), e => e.code === '42501');
  await late('select public.consume_account_deletion_attempt($1::uuid)', id);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec('set role authenticated');
  await assert.rejects(db.exec('select public.export_my_data()'), e => e.code === '42501' && /Rate window parent unavailable/.test(e.message));
  await db.exec('reset role');
  await late("select private.bump_listing_photo_attempt('student_hour',$1,5,interval '1 hour')", id);
  await late("select private.bump_listing_photo_attempt('listing_hour',$1,5,interval '1 hour')", listing);
  assert.equal(await windows(db, 'service_request_windows', id), 0);
  assert.equal(await windows(db, 'listing_photo_attempt_windows', id), 0);
  assert.equal(await windows(db, 'listing_photo_attempt_windows', listing), 0);
});
