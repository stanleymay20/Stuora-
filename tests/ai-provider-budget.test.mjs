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
const reserve = (d, p, t) => one(d, 'select public.reserve_ai_provider_call($1, $2) ok', [p, t]).then(r => r.ok);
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

test('settle replaces the reservation with the reported tokens, never below zero, request stays counted', async t => {
  const d = await db(); t.after(() => d.close());
  await reserve(d, 'groq', 1424);
  await d.query('select public.settle_ai_provider_call($1, $2, $3)', ['groq', 1424, 512]);
  assert.deepEqual([(await budget(d)).minute_tokens, (await budget(d)).day_tokens, (await budget(d)).day_requests], [512, 512, 1]);
  await d.query('select public.settle_ai_provider_call($1, $2, $3)', ['groq', 1424, 2000]);
  assert.equal((await budget(d)).day_tokens, 1088, 'more than reserved is charged');
  await d.query('select public.settle_ai_provider_call($1, $2, $3)', ['groq', 5000, 0]);
  assert.equal((await budget(d)).day_tokens, 0, 'never negative');
  for (const [r, u] of [[0, 10], [100, -1], [null, 10], [100, 30000]]) await d.query('select public.settle_ai_provider_call($1, $2, $3)', ['groq', r, u]);
  assert.equal((await budget(d)).day_tokens, 0, 'invalid settlements change nothing');
});

test('invalid reservations and unknown providers are refused without writing', async t => {
  const d = await db(); t.after(() => d.close());
  for (const [p, n] of [['groq', 0], ['groq', -5], ['groq', 20001], ['groq', null], ['openai', 10], [null, 10]]) assert.equal(await reserve(d, p, n), false);
  assert.equal((await one(d, 'select count(*)::int n from private.ai_provider_budget')).n, 0);
});

test('only service_role can reserve or settle; clients cannot read or change budgets or limits', async t => {
  const d = await db(); t.after(() => d.close());
  const can = async (role, fn) => (await one(d, `select has_function_privilege('${role}', '${fn}', 'execute') v`)).v;
  for (const fn of ['public.reserve_ai_provider_call(text, integer)', 'public.settle_ai_provider_call(text, integer, integer)']) {
    assert.equal(await can('service_role', fn), true);
    assert.equal(await can('anon', fn), false);
    assert.equal(await can('authenticated', fn), false);
  }
  for (const tbl of ['private.ai_provider_budget', 'private.ai_provider_limits']) for (const role of ['anon', 'authenticated', 'service_role'])
    assert.equal((await one(d, `select has_table_privilege('${role}', '${tbl}', 'SELECT,INSERT,UPDATE,DELETE') v`)).v, false, role + ' ' + tbl);
});

test('rollback removes everything; reinstall works', async t => {
  const d = await db(); t.after(() => d.close());
  await d.exec(readFileSync(new URL(`../supabase/rollback/${MIG}.down.sql`, import.meta.url), 'utf8'));
  assert.equal((await one(d, "select to_regprocedure('public.reserve_ai_provider_call(text,integer)') is null and to_regclass('private.ai_provider_budget') is null v")).v, true);
  await d.exec(readFileSync(new URL(`../supabase/migrations/${MIG}.sql`, import.meta.url), 'utf8'));
  assert.equal(await reserve(d, 'groq', 10), true);
});
