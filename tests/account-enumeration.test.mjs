// Can a signed-in member find out, through any function the API serves, that another account is
// suspended or unconfirmed? Every public function a member may execute is called with its real
// signature. A restricted account must answer like a normal one or like a missing one. Functions are read from the catalogue, so a new one is covered without editing this file.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PRIVATE_FUNCTIONS } from '../scripts/acceptance/exposed-schema-probe.mjs';

const dir = new URL('../supabase/migrations/', import.meta.url);
const uuid = (kind, n) => `0000000${kind}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ACCOUNTS = { caller: 1, normal: 2, suspended: 3, unconfirmed: 4 }, MISSING = 9;
/** Ways an id can point at an account: the account itself, or something it owns or wrote. */
const KINDS = { user: 1, listing: 2, group: 3, conversation: 4, report: 5, affiliation: 6, message: 7 };
let db, fns;
const DEFAULTS = { text: "'x'", uuid: 'null', boolean: 'true', integer: '10', jsonb: "'{}'", listing_kind: "'housing'", content_audience: "'members'", report_reason: "'spam'",
  marketplace_condition: "'good'", institution_domain_policy: "'students'", 'timestamp with time zone': 'now()', 'uuid[]': "'{}'" };

before(async () => {
  db = new PGlite();
  await db.exec(readFileSync(new URL('../scripts/backup/supabase-shim.sql', import.meta.url), 'utf8'));
  await db.exec('alter table auth.users add column is_anonymous boolean default false');
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  await db.exec('set session_replication_role = replica');
  for (const [name, n] of Object.entries(ACCOUNTS)) {
    const u = uuid(KINDS.user, n);
    await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,$3)', [u, `${name}@example.test`, name === 'unconfirmed' ? null : new Date()]);
    await db.query(`insert into public.profiles(id,display_name,city) values ($1,'Same name','Berlin')`, [u]);
    await db.query(`insert into public.listings(id,owner_id,kind,status,title,city,price_cents,review_status,audience) values ($1,$2,'housing','active','Same title','Berlin',100,'not_required','members')`, [uuid(KINDS.listing, n), u]);
    await db.query(`insert into public.student_groups(id,owner_id,name,description,city,topic) values ($1,$2,'Same name','Same text','Berlin','Study')`, [uuid(KINDS.group, n), u]);
  }
  // The caller talks with each of them, and each of them writes in the caller's own group.
  for (const n of Object.values(ACCOUNTS).slice(1)) {
    const u = uuid(KINDS.user, n), me = uuid(KINDS.user, ACCOUNTS.caller), c = uuid(KINDS.conversation, n);
    await db.query(`insert into public.conversations(id,creator_id,title) values ($1,$2,'Same title')`, [c, me]);
    await db.query(`insert into public.conversation_members(conversation_id,user_id) values ($1,$2),($1,$3)`, [c, me, u]);
    await db.query(`insert into public.messages(id,conversation_id,sender_id,body) values ($1,$2,$3,'Same text')`, [uuid(KINDS.message, n), c, u]);
    await db.query(`insert into public.student_group_messages(id,group_id,author_id,body) values ($1,$2,$3,'Same text')`, [uuid(KINDS.message, n), uuid(KINDS.group, ACCOUNTS.caller), u]);
  }
  await db.query(`insert into public.student_group_members(group_id,user_id) values ($1,$2) on conflict do nothing`, [uuid(KINDS.group, ACCOUNTS.caller), uuid(KINDS.user, ACCOUNTS.caller)]);
  await db.exec("insert into private.employer_window(ends_at) values(statement_timestamp()+interval '1 hour')");
  await db.query(`insert into public.account_suspensions(user_id,reason) values ($1,'Suspended for this test.')`, [uuid(KINDS.user, ACCOUNTS.suspended)]);
  // moderate_report closes every listing of an account it suspends and takes it out of the directory.
  await db.query(`update public.listings set status='closed' where owner_id=$1`, [uuid(KINDS.user, ACCOUNTS.suspended)]);
  await db.query(`update public.profiles set is_discoverable=false where id=$1`, [uuid(KINDS.user, ACCOUNTS.suspended)]);
  await db.exec('set session_replication_role = origin');
  fns = (await db.query(`select p.proname name, n.nspname schema, coalesce(p.proargnames[1:p.pronargs],'{}') args, array(select format_type(t,null) from unnest(p.proargtypes) t) types
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('authenticated',p.oid,'execute') order by 1`)).rows;
});
after(() => db.close());

async function answer(fn, args, raw = false) {
  const sql = `select to_json(r)::text a from public.${fn.name}(${fn.args.map((a, i) => `${a} => ${args[i]}`).join(', ')}) r`;
  await db.exec('begin');
  try {
    await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [uuid(KINDS.user, ACCOUNTS.caller)]); await db.exec('set local role authenticated');
    const out = JSON.stringify((await db.query(sql)).rows.map(r => r.a));
    return raw ? out : 'ok ' + out.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>').replace(/\d{4}-\d\d-\d\d[T ][0-9:.+Z]+/g, '<time>');
  } catch (e) { return `${e.code} ${e.message}`; } finally { await db.exec('rollback'); }
}

/** Calls fn with `id` in argument i; other ids are null, except that the caller owns the group. */
const callWith = (fn, i, id, target) => answer(fn, fn.types.map((t, j) => j === i ? (t === 'uuid[]' ? `array['${id}']::uuid[]` : `'${id}'`) : fn.args[j] === 'p_target_kind' ? `'${target}'`
  : fn.args[j] === 'p_group_id' ? `'${uuid(KINDS.group, ACCOUNTS.caller)}'` : DEFAULTS[t.replace('public.', '')]));

test('no function tells a member that an account is suspended or unconfirmed', async () => {
  const unknown = fns.flatMap(f => f.types).filter(t => !(t.replace('public.', '') in DEFAULTS)); assert.deepEqual(unknown, [], 'add a default for new argument types');
  const existence = new Set(); let calls = 0;
  // uuid[] arguments (job_sources) are probed the same way, one id per call.
  for (const fn of fns) for (const [i, type] of fn.types.entries()) if (type === 'uuid' || type === 'uuid[]') for (const [kind, k] of Object.entries(KINDS))
    for (const target of fn.name === 'report_content' ? ['listing', 'group_message', 'message', 'user'] : [null]) {
      const answers = [];
      for (const n of [MISSING, ACCOUNTS.normal, ACCOUNTS.suspended, ACCOUNTS.unconfirmed]) { calls++; answers.push(await callWith(fn, i, uuid(k, n), target)); }
      const [missing, normal, ...restricted] = answers;
      for (const got of restricted) {
        assert.ok(got === normal || got === missing, `${fn.name} gives its own answer for a restricted ${target ?? kind}: ${got}`);
        if (got !== missing) existence.add(`${fn.name}:${target ?? kind}`);
      }
    }
  assert.ok(calls > 500, String(calls));
  // Where a restricted account still answers like a normal one. Each needs an id the member already has,
  // and reveals that something exists, not its state. Reviewed 19 Dec 2026; a new entry must be reviewed too.
  assert.deepEqual([...existence].sort(), ['conversation_safety_state:conversation', 'remove_student_group_member:user', 'report_content:group_message', 'report_content:listing',
    'report_content:message', 'report_content:user', 'set_conversation_block:conversation']);
});

test('no function hands a member the id of a restricted account', async () => {
  for (const fn of fns) { const out = await answer(fn, fn.types.map(t => DEFAULTS[t.replace('public.', '')]), true);
    for (const who of ['suspended', 'unconfirmed']) assert.ok(!out.includes(uuid(KINDS.user, ACCOUNTS[who])), `${fn.name} names the ${who} account`); }
});

test('the live probe tries exactly the private functions members can execute, with their real arguments', async () => {
  const sql = readFileSync(new URL('../scripts/acceptance/exposed-schema-db.sql', import.meta.url), 'utf8');
  const { evidence } = (await db.query(sql)).rows[0];
  assert.deepEqual(Object.fromEntries(evidence.private_callable.map(f => [f.name, f.args])), Object.fromEntries(Object.entries(PRIVATE_FUNCTIONS).map(([n, a]) => [n, Object.keys(a)])));
  // The same query feeds the probe, so every field it needs is there with the right type.
  const { checkEvidence, STAGING_SYSTEM_IDENTIFIER } = await import('../scripts/acceptance/exposed-schema-probe.mjs');
  const notLocal = { extensions: ['plpgsql'], graphql_functions: [{ signature: 'graphql_public.graphql', placeholder: true }], system_identifier: STAGING_SYSTEM_IDENTIFIER };
  assert.match(evidence.system_identifier, /^\d+$/); assert.ok(Array.isArray(evidence.extensions));
  assert.deepEqual(checkEvidence({ ...evidence, ...notLocal }, 'after', new Date()).filter(l => l.result !== 'PASS'), []);
  assert.equal(evidence.anon_private_usage, false); assert.equal(evidence.public_views, 0); assert.equal(evidence.anon_public_functions, 0);
  assert.doesNotMatch(sql.replace(/--.*/g, ''), /\b(insert|update|delete|drop|alter|grant|create)\b/i);
});

test('F-01 fixed: who can be messaged about a listing is who can be seen', async () => {
  const fn = fns.find(f => f.name === 'start_listing_conversation');
  const visible = async n => { await db.exec('begin'); try { await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [uuid(KINDS.user, ACCOUNTS.caller)]); await db.exec('set local role authenticated');
    return (await db.query('select id from public.listings where id=$1', [uuid(KINDS.listing, n)])).rows.length === 1; } finally { await db.exec('rollback'); } };
  const start = n => callWith(fn, 0, uuid(KINDS.listing, n)), missing = await start(MISSING);
  assert.match(missing, /^22023 /);
  // Every combination of owner, listing status, review, audience and kind: no start without sight, and no
  // sight without start, except where a written rule says so.
  let compared = 0, allowed = 0;
  for (const who of ['normal', 'suspended', 'unconfirmed']) for (const status of ['active', 'draft', 'closed']) for (const review of ['not_required', 'approved', 'pending', 'rejected'])
    for (const audience of ['members', 'verified_students']) for (const kind of ['housing', 'marketplace', 'event', 'trip']) {
      await db.exec('set session_replication_role = replica');
      const possible = await db.query('update public.listings set status=$2,review_status=$3,audience=$4,kind=$5 where id=$1', [uuid(KINDS.listing, ACCOUNTS[who]), status, review, audience, kind])
        .then(() => true, e => { assert.equal(e.code, '23514'); return false; }); // a table rule forbids this combination
      await db.exec('set session_replication_role = origin');
      if (!possible) continue;
      const seen = await visible(ACCOUNTS[who]), got = await start(ACCOUNTS[who]), label = [who, status, review, audience, kind].join('/'); compared++;
      if (got.startsWith('ok ')) { allowed++; assert.ok(seen, `${label}: conversation about a listing the member cannot see`); assert.equal(who, 'normal'); }
      else if (who !== 'normal') assert.equal(got, missing, `${label}: a restricted owner must look like a missing listing`);
    }
  assert.ok(compared >= 100, String(compared)); assert.equal(allowed, 4, 'exactly: active, reviewed where needed, open to members, one per kind');
  // The suspended account's listing stays unavailable even if it were active again.
  assert.equal(await start(ACCOUNTS.suspended), missing);
});

test('F-01 rollback restores exactly the function that is live on staging, and the migration can be applied again', async () => {
  const sql = (d, n) => readFileSync(new URL(`../supabase/${d}/20261220010000_conversation_owner_eligibility${n}.sql`, import.meta.url), 'utf8');
  const state = async () => (await db.query(`select md5(prosrc) body, prosecdef, proconfig::text, proacl::text, pg_get_userbyid(proowner) owner from pg_proc where oid='private.start_listing_conversation_impl(uuid)'::regprocedure`)).rows[0];
  const after = await state();
  await assert.rejects(db.exec(sql('migrations', '')), /not the reviewed version/); await db.exec('rollback');
  await db.exec(sql('rollback', '.down')); const before = await state();
  assert.equal(before.body, '9dd372a2a6c01583ff175b6c973522d9');
  await db.exec(sql('migrations', '')); assert.deepEqual(await state(), after);
  assert.deepEqual({ ...after, body: '' }, { ...before, body: '' }, 'owner, grants and settings unchanged');
});
