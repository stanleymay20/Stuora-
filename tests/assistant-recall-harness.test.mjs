// R-16 recall harness: refusals send zero requests; quota plan; classification; acceptance verdict.
// No network: fetch is a counting fake. Review of #148 (22 Dec).
import assert from 'node:assert/strict';
import test from 'node:test';
import { HOST, PLAN, budget, classify, loadCases, run, summarise, validateIds, verdict } from '../scripts/acceptance/assistant-recall.mjs';

const RUN = 'r16t1222';
const { listings, cases } = loadCases();
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IDS = Object.fromEntries(listings.map((l, n) => [l.key, uuid(n + 1)]));
const SEARCHER = { email: `qa-member-c-${RUN}@qa.gismate.invalid`, password: 'x'.repeat(24), user_id: uuid(900), created_for_run: RUN };
const MANIFEST = { run: RUN, searcher: SEARCHER };
const KEY = { STUORA_PUBLISHABLE_KEY: 'sb_publishable_testfixture123' };
const ARGS = ['--run', RUN, '--manifest', 'm.json', '--ids', 'i.json'];
const jwt = claims => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;

function fakes({ manifest = MANIFEST, ids = IDS, answer } = {}) {
  const calls = [], lines = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/auth/v1/token')) return { status: 200, json: async () => ({ access_token: jwt({ sub: SEARCHER.user_id, email: SEARCHER.email }) }) };
    const { query } = JSON.parse(init.body);
    const kase = cases.find(c => c.query === query);
    return answer ? answer(kase, calls.length) : { status: 200, json: async () => ({ source: 'groq', results: (kase.expect ?? []).map(k => ({ id: IDS[k] })).concat(kase.browse ? [{ id: IDS.billy }] : []) }) };
  };
  const read = p => JSON.stringify(p === 'm.json' ? manifest : ids);
  return { calls, lines, deps: { fetch, read, log: l => lines.push(l), sleep: async () => {} } };
}
const refuses = async (argv, env, opts, pattern) => {
  const f = fakes(opts);
  await assert.rejects(run(argv, env, f.deps), pattern);
  assert.equal(f.calls.length, 0, 'no request may be sent');
};

test('the host is fixed to stuora-staging and URL overrides are refused before any request', async () => {
  assert.equal(HOST, 'uptjcspizukpjcoayhtn.supabase.co');
  await refuses(ARGS, { ...KEY, SUPABASE_URL: 'https://evil.supabase.co' }, {}, /host is fixed/);
  await refuses(['--url', 'https://mljmifovcthvtuquvyzf.supabase.co', ...ARGS], KEY, {}, /argument/);
});
test('wrong key, bad run id, malformed or oversized arguments send nothing', async () => {
  await refuses(ARGS, {}, {}, /publishable key/);
  await refuses(ARGS, { STUORA_PUBLISHABLE_KEY: 'sb_secret_abcdefghijkl' }, {}, /publishable key/);
  await refuses(['--run', 'BAD RUN', '--manifest', 'm.json', '--ids', 'i.json'], KEY, {}, /run/);
  await refuses([...ARGS, '--repeats', '4'], KEY, {}, /repeats/);
  await refuses([...ARGS, '--repeats', '1e3'], KEY, {}, /repeats/);
  await refuses([...ARGS, '--pause-ms', '8000'], KEY, {}, /pause/);
  await refuses([...ARGS, '--pause-ms', '9'.repeat(300)], KEY, {}, /argument/);
  await refuses([...ARGS, '--repeats'], KEY, {}, /argument/);
});
test('the manifest must be this run\'s own fresh synthetic searcher', async () => {
  await refuses(ARGS, KEY, { manifest: { ...MANIFEST, run: 'other123' } }, /another run/);
  await refuses(ARGS, KEY, { manifest: { run: RUN, searcher: { ...SEARCHER, email: 'stanley@example.com' } } }, /synthetic/);
  await refuses(ARGS, KEY, { manifest: { run: RUN, searcher: { ...SEARCHER, email: `qa-member-a-${RUN}@qa.gismate.invalid` } } }, /synthetic/);
  await refuses(ARGS, KEY, { manifest: { run: RUN, searcher: { ...SEARCHER, created_for_run: 'old12345' } } }, /created for this run/);
  await refuses(ARGS, KEY, { manifest: { run: RUN, searcher: { ...SEARCHER, user_id: 'x' } } }, /UUID/);
});
test('fixture ids must map every key to a distinct UUID, nothing more', async () => {
  const { [listings[0].key]: _, ...missing } = IDS;
  await refuses(ARGS, KEY, { ids: missing }, /exactly/);
  await refuses(ARGS, KEY, { ids: { ...IDS, extra: uuid(99) } }, /exactly/);
  await refuses(ARGS, KEY, { ids: { ...IDS, [listings[1].key]: IDS[listings[0].key] } }, /unique/);
  await refuses(ARGS, KEY, { ids: { ...IDS, [listings[1].key]: 'not-a-uuid' } }, /UUID/);
  assert.equal(validateIds(IDS, listings), IDS);
});
test('the plan is 30 requests at least 15 s apart, inside 5/minute and 40/day with headroom', () => {
  assert.equal(cases.length * PLAN.maxRepeats, 30);
  assert.deepEqual(budget(3, 15_000, 10), { total: 30, perMinute: 4, minutes: 8 });
  assert.throws(() => budget(3, 15_000, 11), /exceeds/);
  assert.throws(() => budget(3, 12_000, 10), /headroom/);
});
test('a signed-in identity other than the manifest searcher stops before any assistant call', async () => {
  const f = fakes();
  const inner = f.deps.fetch;
  f.deps.fetch = async (url, init) => url.includes('/auth/') ? { status: 200, json: async () => ({ access_token: jwt({ sub: uuid(1), email: SEARCHER.email }) }) } : inner(url, init);
  await assert.rejects(run(ARGS, KEY, f.deps), /not the manifest searcher/);
  assert.equal(f.calls.filter(c => c.url.includes('/functions/')).length, 0);
});
test('a full run sends 30 assistant calls to staging only, prints no secret, and passes when every gating case succeeds', async () => {
  const f = fakes();
  const { verdict: v } = await run(ARGS, KEY, f.deps);
  assert.equal(v.result, 'PASS');
  assert.equal(f.calls.filter(c => c.url.includes('/functions/v1/stuora-assistant')).length, 30);
  assert.ok(f.calls.every(c => c.url.startsWith(`https://${HOST}/`) && c.init.signal && c.init.credentials === 'omit'));
  const out = f.lines.join('\n');
  for (const secret of [SEARCHER.password, KEY.STUORA_PUBLISHABLE_KEY, 'access_token']) assert.ok(!out.includes(secret), secret);
});
test('one throttled answer stops the run: no further requests and no verdict', async () => {
  const f = fakes({ answer: (kase, n) => n === 5 ? { status: 429, json: async () => ({ code: 'RATE_LIMIT' }) } : { status: 200, json: async () => ({ results: (kase.expect ?? []).map(k => ({ id: IDS[k] })) }) } });
  const { verdict: v } = await run(ARGS, KEY, f.deps);
  assert.equal(f.calls.length, 5);
  assert.equal(v.result, 'INVALID');
});
test('an unknown listing id is an integrity failure, even next to every expected item', () => {
  const k = { expect: ['leselampe'], forbid: ['lampenschirm'] };
  const r = classify(200, { results: [{ id: IDS.leselampe }, { id: uuid(777) }] }, k, IDS);
  assert.equal(r.outcome, 'integrity_failure');
  assert.equal(verdict(summarise([{ case: 'de-descriptive', ...r }]), cases).result, 'FAIL');
});
test('forbidden distractors are recorded even on a miss; malformed answers are errors', () => {
  const k = { expect: ['leselampe'], forbid: ['lampenschirm'] };
  assert.deepEqual(classify(200, { results: [{ id: IDS.lampenschirm }] }, k, IDS).forbidden, ['lampenschirm']);
  assert.equal(classify(200, { results: [{ id: IDS.leselampe }, { id: IDS.lampenschirm }] }, k, IDS).outcome, 'imprecise');
  assert.equal(classify(200, { results: [{ title: 'no id' }] }, k, IDS).outcome, 'integrity_failure');
  assert.equal(classify(200, { results: 'x' }, k, IDS).outcome, 'error');
  assert.equal(classify(503, null, k, IDS).outcome, 'error');
  assert.equal(classify(429, { code: 'RATE_LIMIT' }, k, IDS).outcome, 'throttled');
});
test('acceptance: gating cases need every attempt; exploratory cases never decide; a forbidden item shown fails', () => {
  const gating = cases.filter(c => c.gating);
  assert.deepEqual(cases.filter(c => !c.gating).map(c => c.id).sort(), ['en-code', 'en-descriptive']);
  const rows = cases.flatMap(c => [1, 2, 3].map(a => ({ case: c.id, attempt: a, outcome: c.gating ? 'success' : 'miss' })));
  assert.equal(verdict(summarise(rows), cases).result, 'PASS');
  rows[0] = { ...rows[0], outcome: 'miss' };
  assert.match(verdict(summarise(rows), cases).reason, new RegExp(gating[0].id));
  rows[0] = { ...rows[0], outcome: 'miss', forbidden: ['lampenschirm'] };
  assert.equal(verdict(summarise(rows), cases).result, 'FAIL');
  assert.equal(verdict(summarise(rows.slice(1)), cases).result, 'INVALID');
});
test('every case names only fixture keys, and English price uses English fixtures', () => {
  const keys = new Set(listings.map(l => l.key));
  for (const c of cases) for (const k of [...(c.expect ?? []), ...(c.forbid ?? [])]) assert.ok(keys.has(k), `${c.id}: ${k}`);
  assert.deepEqual(cases.find(c => c.id === 'en-price').expect, ['bike_en_cheap']);
});

// Review of #148 (11:19): reduced runs never qualify; prototype names are never fixture ids; secrets never logged.
const allSuccess = (perCase, only) => cases.flatMap(c => Array.from({ length: only?.[c.id] ?? perCase }, (_, a) => ({ case: c.id, attempt: a + 1, outcome: 'success' })));
test('reviewer reproduction: one successful attempt per case is INVALID, not PASS', () => {
  assert.equal(verdict(summarise(cases.map(c => ({ case: c.id, outcome: 'success' }))), cases).result, 'INVALID');
});
test('only exactly three attempts for every declared case, 30 in all, can qualify', () => {
  assert.equal(verdict(summarise(allSuccess(3)), cases).result, 'PASS');
  assert.equal(verdict(summarise(allSuccess(2)), cases).result, 'INVALID');
  assert.equal(verdict(summarise(allSuccess(4)), cases).result, 'INVALID');
  // 30 in total but unevenly spread (4 + 2) is not three per case.
  assert.equal(verdict(summarise(allSuccess(3, { [cases[0].id]: 4, [cases[1].id]: 2 })), cases).result, 'INVALID');
  // A case missing entirely, or an undeclared case added, is incomplete.
  assert.equal(verdict(summarise(allSuccess(3).filter(r => r.case !== cases[9].id)), cases).result, 'INVALID');
  assert.equal(verdict(summarise([...allSuccess(3), { case: 'not-declared', outcome: 'success' }]), cases).result, 'INVALID');
});
test('a --repeats 2 run completes but can never pass', async () => {
  const f = fakes();
  const { verdict: v } = await run([...ARGS, '--repeats', '2'], KEY, f.deps);
  assert.equal(f.calls.filter(c => c.url.includes('/functions/')).length, 20);
  assert.equal(v.result, 'INVALID');
});
test('reviewer reproduction: prototype property names and malformed ids are integrity failures', () => {
  const ids = { a: '00000000-0000-4000-8000-000000000001' };
  for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    const r = classify(200, { results: [{ id }] }, { browse: true }, ids);
    assert.equal(r.outcome, 'integrity_failure', id);
  }
  for (const bad of [null, 42, {}, [], { id: 7 }, { id: '' }, { id: 'not-a-uuid' }, { id: '00000000-0000-4000-8000-00000000000Z' }]) {
    assert.equal(classify(200, { results: [bad] }, { browse: true }, ids).outcome, 'integrity_failure', JSON.stringify(bad));
  }
  // A well-formed UUID that is not a fixture is unknown, and also fails integrity.
  assert.equal(classify(200, { results: [{ id: '00000000-0000-4000-8000-000000000099' }] }, { browse: true }, ids).outcome, 'integrity_failure');
});
test('an integrity failure fails the run even when a throttle or error would otherwise invalidate it', () => {
  const rows = allSuccess(3);
  rows[0] = { ...rows[0], outcome: 'integrity_failure' };
  rows[1] = { ...rows[1], outcome: 'throttled' };
  assert.equal(verdict(summarise(rows), cases).result, 'FAIL');
  assert.equal(verdict(summarise(rows.slice(0, 5)), cases).result, 'FAIL');
});
test('malformed manifest or ids JSON is refused without echoing its contents, before any request', async () => {
  const secret = 'Pa55word-that-must-not-leak-123';
  for (const [manifest, ids] of [[`{"run":"${RUN}","searcher":{"password":"${secret}"`, JSON.stringify(IDS)], [JSON.stringify(MANIFEST), `{"broken": "${secret}`]]) {
    const calls = [], lines = [];
    const deps = { fetch: async () => { calls.push(1); return { status: 200, json: async () => ({}) }; }, read: p => p === 'm.json' ? manifest : ids, log: l => lines.push(l), sleep: async () => {} };
    await assert.rejects(run(ARGS, KEY, deps), e => /not valid JSON \(contents not shown\)/.test(e.message) && !e.message.includes(secret));
    assert.equal(calls.length, 0);
    assert.ok(!lines.join('').includes(secret));
  }
});
