// Shared AI provider budget (migration 20261213190000): requests and tokens, per minute and
// per day, enforced atomically; settle refunds/charges; only service_role may call it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const MIG = '20261213190000_ai_provider_budget';
async function db() {
  const t = readFileSync(new URL('./database-gismate.test.mjs', import.meta.url), 'utf8');
  const boot = t.slice(t.indexOf('await db.exec(`') + 15);
  const d = new PGlite();
  await d.exec(boot.slice(0, boot.indexOf('`);')));
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql') && !f.startsWith('20261212121000')).sort())
    await d.exec(readFileSync(new URL(f, dir), 'utf8'));
  return d;
}
const one = async (d, sql, args) => (await d.query(sql, args)).rows[0];
const reserveId = (d, p, t) => one(d, 'select public.reserve_ai_provider_call($1, $2) id', [p, t]).then(r => r.id);
const reserve = async (d, p, t) => (await reserveId(d, p, t)) !== null;
const settle = (d, id, used) => one(d, 'select public.settle_ai_provider_call($1, $2) ok', [id, used]).then(r => r.ok);
const budget = (d, p = 'groq') => one(d, 'select * from private.ai_provider_budget where provider = $1', [p]);

test('limits are 90% of the published Groq free tier and adjustable as data', async t => {
  const d = await db(); t.after(() => d.close());
  assert.deepEqual(await one(d, "select minute_requests, minute_tokens, day_requests, day_tokens from private.ai_provider_limits where provider = 'groq'"),
    { minute_requests: 27, minute_tokens: 7200, day_requests: 900, day_tokens: 180000 });
});

test('per-minute request and token limits are enforced; a new minute starts afresh', async t => {
  const d = await db(); t.after(() => d.close());
  await d.exec("update private.ai_provider_limits set minute_requests = 3, minute_tokens = 100000 where provider = 'groq'");
  assert.deepEqual([await reserve(d, 'groq', 10), await reserve(d, 'groq', 10), await reserve(d, 'groq', 10), await reserve(d, 'groq', 10)], [true, true, true, false]);
  assert.equal((await budget(d)).minute_requests, 3, 'a refusal charges nothing');
  await d.exec("update private.ai_provider_budget set minute_start = minute_start - interval '1 minute'");
  assert.equal(await reserve(d, 'groq', 10), true);
  await d.exec("update private.ai_provider_limits set minute_requests = 100, minute_tokens = 1500 where provider = 'groq'");
  await d.exec("update private.ai_provider_budget set minute_start = minute_start - interval '1 minute'");
  assert.deepEqual([await reserve(d, 'groq', 1424), await reserve(d, 'groq', 1424)], [true, false], 'tokens can run out before requests');
});

test('day request and token limits hold across minutes; tokens can be exhausted first', async t => {
  const d = await db(); t.after(() => d.close());
  await d.exec("update private.ai_provider_limits set minute_requests = 1000, minute_tokens = 1000000, day_requests = 900, day_tokens = 3000 where provider = 'groq'");
  assert.equal(await reserve(d, 'groq', 1424), true);
  await d.exec("update private.ai_provider_budget set minute_start = minute_start - interval '1 minute'");
  assert.equal(await reserve(d, 'groq', 1424), true);
  await d.exec("update private.ai_provider_budget set minute_start = minute_start - interval '1 minute'");
  assert.equal(await reserve(d, 'groq', 1424), false, 'day tokens exhausted although only 2 of 900 requests used');
  await d.exec("update private.ai_provider_budget set day_start = day_start - interval '1 day', minute_start = minute_start - interval '1 minute'");
  assert.equal(await reserve(d, 'groq', 1424), true, 'a new UTC day starts afresh');
});

test('settle applies the reported tokens exactly once per reservation id; repeats and unknown ids change nothing', async t => {
  const d = await db(); t.after(() => d.close());
  const id = await reserveId(d, 'groq', 1424);
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal(await settle(d, id, 512), true);
  assert.deepEqual([(await budget(d)).minute_tokens, (await budget(d)).day_tokens, (await budget(d)).day_requests], [512, 512, 1]);
  assert.equal(await settle(d, id, 512), false, 'a repeated settlement is a no-op');
  assert.equal(await settle(d, id, 0), false, 'even with a different count');
  assert.equal((await budget(d)).day_tokens, 512);
  assert.equal(await settle(d, '00000000-0000-4000-8000-000000000000', 0), false, 'unknown id');
  for (const [r, u] of [[null, 10], [id, -1], [id, 30000], [id, null]]) assert.equal(await settle(d, r, u), false);
  assert.deepEqual(await one(d, 'select used_tokens, settled_at is not null settled from private.ai_provider_reservations where id = $1', [id]), { used_tokens: 512, settled: true });
});

test('a larger reported count is charged, never below zero', async t => {
  const d = await db(); t.after(() => d.close());
  const id = await reserveId(d, 'groq', 1000);
  assert.equal(await settle(d, id, 1600), true);
  assert.equal((await budget(d)).day_tokens, 1600);
  const id2 = await reserveId(d, 'groq', 100);
  await d.exec('update private.ai_provider_budget set day_tokens = 50, minute_tokens = 50');
  assert.equal(await settle(d, id2, 0), true);
  assert.deepEqual([(await budget(d)).day_tokens, (await budget(d)).minute_tokens], [0, 0]);
});

test('a delayed settlement adjusts only the windows its reservation was charged to, never a later window', async t => {
  const d = await db(); t.after(() => d.close());
  // Reserved in the previous minute (same UTC day), settled now: the day is refunded, the current minute is not.
  const a = await reserveId(d, 'groq', 1424);
  await d.query("update private.ai_provider_reservations set minute_start = minute_start - interval '1 minute' where id = $1", [a]);
  assert.equal(await settle(d, a, 400), true);
  assert.deepEqual([(await budget(d)).minute_tokens, (await budget(d)).day_tokens], [1424, 400]);
  // Reserved on the previous UTC day, settled today: today's counters are untouched.
  await d.exec('update private.ai_provider_budget set minute_tokens = 0, day_tokens = 0');
  const b = await reserveId(d, 'groq', 1424);
  await d.query("update private.ai_provider_reservations set minute_start = minute_start - interval '1 day', day_start = day_start - interval '1 day' where id = $1", [b]);
  assert.equal(await settle(d, b, 0), true);
  assert.deepEqual([(await budget(d)).minute_tokens, (await budget(d)).day_tokens], [1424, 1424], 'refund of a past day never lowers today');
  // The budget rolled to a new minute after the reservation (a later reservation came in): minute untouched, day adjusted.
  await d.exec('update private.ai_provider_budget set minute_tokens = 0, day_tokens = 0');
  const c = await reserveId(d, 'groq', 1000);
  await d.exec("update private.ai_provider_budget set minute_start = minute_start + interval '1 minute', minute_tokens = 7");
  assert.equal(await settle(d, c, 0), true);
  assert.deepEqual([(await budget(d)).minute_tokens, (await budget(d)).day_tokens], [7, 0]);
});

test('reservations record no user data, and old ones are purged', async t => {
  const d = await db(); t.after(() => d.close());
  const cols = (await d.query("select column_name from information_schema.columns where table_schema = 'private' and table_name = 'ai_provider_reservations' order by 1")).rows.map(r => r.column_name);
  assert.deepEqual(cols, ['day_start', 'id', 'minute_start', 'provider', 'reserved_at', 'settled_at', 'tokens', 'used_tokens']);
  const old = await reserveId(d, 'groq', 10);
  await d.query("update private.ai_provider_reservations set reserved_at = reserved_at - interval '3 days' where id = $1", [old]);
  await reserve(d, 'groq', 10);
  assert.equal((await one(d, 'select count(*)::int n from private.ai_provider_reservations where id = $1', [old])).n, 0);
});

test('invalid reservations and unknown providers are refused without writing', async t => {
  const d = await db(); t.after(() => d.close());
  for (const [p, n] of [['groq', 0], ['groq', -5], ['groq', 20001], ['groq', null], ['openai', 10], [null, 10]]) assert.equal(await reserve(d, p, n), false);
  assert.equal((await one(d, 'select count(*)::int n from private.ai_provider_budget')).n, 0);
  assert.equal((await one(d, 'select count(*)::int n from private.ai_provider_reservations')).n, 0);
});

test('only service_role can reserve or settle; clients cannot read or change budgets or limits', async t => {
  const d = await db(); t.after(() => d.close());
  const can = async (role, fn) => (await one(d, `select has_function_privilege('${role}', '${fn}', 'execute') v`)).v;
  for (const fn of ['public.reserve_ai_provider_call(text, integer)', 'public.settle_ai_provider_call(uuid, integer)']) {
    assert.equal(await can('service_role', fn), true);
    assert.equal(await can('anon', fn), false);
    assert.equal(await can('authenticated', fn), false);
  }
  for (const tbl of ['private.ai_provider_budget', 'private.ai_provider_limits', 'private.ai_provider_reservations']) for (const role of ['anon', 'authenticated', 'service_role'])
    assert.equal((await one(d, `select has_table_privilege('${role}', '${tbl}', 'SELECT,INSERT,UPDATE,DELETE') v`)).v, false, role + ' ' + tbl);
});

test('removing the budget is refused while the last 24 hours would be forgotten; reapplying over it changes nothing', async t => {
  const d = await db(); t.after(() => d.close());
  const file = (dir, name) => readFileSync(new URL(`../supabase/${dir}/${name}.sql`, import.meta.url), 'utf8');
  const used = () => one(d, "select day_requests r, day_tokens t from private.ai_provider_budget where provider='groq'");
  assert.equal(await reserve(d, 'groq', 500), true);
  const before = await used();
  await assert.rejects(d.exec(file('rollback', `${MIG}.down`)), e => e.code === '55000' && /last 24 hours/.test(e.message));
  await d.exec('rollback');
  assert.deepEqual(await used(), before, 'refused rollback keeps the counters');
  await assert.rejects(d.exec(file('migrations', MIG)), e => e.code === '42P07');
  await d.exec('rollback');
  assert.deepEqual(await used(), before, 'reapplied migration keeps the counters');
  assert.equal(await reserve(d, 'groq', 500), true, 'and the budget still works');
  // The lock-order change can go back and forth without losing a count, but only once calls have stopped.
  const now = await used(), body = () => one(d, "select md5(prosrc) v from pg_proc where proname='settle_ai_provider_call'"), fixed = await body();
  await assert.rejects(d.exec(file('rollback', '20261219070000_ai_budget_lock_order.down')), e => e.code === '55000' && /still running/.test(e.message));
  await d.exec('rollback');
  assert.deepEqual([await used(), await body()], [now, fixed], 'a refused rollback leaves the corrected functions in place');
  await d.exec("update private.ai_provider_reservations set reserved_at = now() - interval '6 minutes'");
  await d.exec(file('rollback', '20261219070000_ai_budget_lock_order.down')); await d.exec(file('migrations', '20261219070000_ai_budget_lock_order'));
  assert.deepEqual(await used(), now);
  assert.deepEqual(await body(), fixed);
  const report = readFileSync(new URL('../scripts/ai/usage-report.sql', import.meta.url), 'utf8');
  const usage = (await d.query(report)).rows.find(r => r.provider === 'groq');
  assert.deepEqual([Number(usage.calls), Number(usage.unsettled), Number(usage.reserved_tokens), Number(usage.day_tokens_used)], [2, 2, 1000, 1000]);
  assert.doesNotMatch(report.replace(/--.*/g, ''), /\b(insert|update|delete|drop|alter|grant|create)\b/i);
  await d.exec("update private.ai_provider_reservations set reserved_at = now() - interval '25 hours'");
  await d.exec(file('rollback', `${MIG}.down`));
  assert.equal((await one(d, "select to_regprocedure('public.reserve_ai_provider_call(text,integer)') is null and to_regclass('private.ai_provider_budget') is null and to_regclass('private.ai_provider_reservations') is null v")).v, true);
  await d.exec(file('rollback', `${MIG}.down`)); // harmless when already gone
  await d.exec(file('migrations', MIG));
  assert.equal(await reserve(d, 'groq', 10), true);
});
