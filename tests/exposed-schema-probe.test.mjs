import test from 'node:test';
import assert from 'node:assert/strict';
import { AFTER_ONLY, inventory, PRIVATE_FUNCTIONS, probe, STAGING_SYSTEM_IDENTIFIER } from '../scripts/acceptance/exposed-schema-probe.mjs';

const ID = '11111111-1111-4111-8111-111111111111', HOST = 'https://uptjcspizukpjcoayhtn.supabase.co', EMAIL = 'qa-member-a-run1@qa.gismate.invalid';
const jwt = c => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;
const CLAIMS = { iss: `${HOST}/auth/v1`, aud: 'authenticated', role: 'authenticated', sub: ID };
const now = new Date('2026-12-19T12:00:00Z');
const EVIDENCE = { captured_at: '2026-12-19T11:00:00Z', system_identifier: STAGING_SYSTEM_IDENTIFIER, fast_rules_active: true, extensions: ['plpgsql'], graphql_functions: [{ signature: 'graphql_public.graphql', placeholder: true }], anon_private_usage: false, anon_public_functions: 0, public_views: 0,
  private_callable: Object.entries(PRIVATE_FUNCTIONS).map(([name, a]) => ({ name, args: Object.keys(a) })) };
const BEFORE = { ...EVIDENCE, fast_rules_active: false, private_callable: EVIDENCE.private_callable.filter(f => !AFTER_ONLY.includes(f.name)) };
const json = (status, body) => new Response(JSON.stringify(body), { status });
const DISABLED = { errors: [{ message: 'pg_graphql extension is not enabled.' }] };

/** A stand-in for the hosted API; each test changes one thing. */
const api = ({ served = ['public', 'graphql_public'], graphql = () => json(200, DISABLED), user = { id: ID, role: 'authenticated', email: EMAIL }, own = [{ id: ID }], moderator = false, refusal, wrappers = [], seen = [] } = {}) => async (url, init) => {
  seen.push([url, init.method, 'Authorization' in init.headers, init.body]); const path = new URL(url).pathname, member = 'Authorization' in init.headers, schema = init.headers['Accept-Profile'] ?? init.headers['Content-Profile'] ?? 'public';
  if (path === '/graphql/v1') return graphql(JSON.parse(init.body).query);
  if (path === '/auth/v1/user') return user ? json(200, user) : json(403, { code: 'bad_jwt' });
  if (!served.includes(schema)) return json(406, refusal ?? { code: 'PGRST106', message: `Invalid schema: ${schema}`, hint: `Only the following schemas are exposed: ${served.join(', ')}` });
  const fn = path.match(/\/rpc\/(.+)/)?.[1];
  if (fn?.startsWith('am_i_')) return member ? json(200, fn === 'am_i_moderator' && moderator) : json(401, { code: '42501' });
  if (fn) return schema === 'private' || wrappers.includes(fn) ? json(200, ['an-id']) : json(404, { code: 'PGRST202' });
  return json(200, path.endsWith('/profiles') ? own : []);
};
const run = (over = {}, input = {}) => probe({ key: 'k', token: jwt(CLAIMS), userId: ID, evidence: EVIDENCE, phase: 'after', now, fetchImpl: api(over), ...input });
const failed = r => r.lines.filter(l => l.result !== 'PASS').map(l => l.check);

test('passes only with a proven member, every refusal, and fresh database evidence', async () => {
  const seen = [], ok = await run({ seen });
  assert.equal(ok.result, 'PASS', failed(ok).join('; ')); assert.equal(ok.lines.find(l => l.served)?.served, 'public, graphql_public');
  assert.ok(seen.every(([u]) => u.startsWith(HOST + '/')));
  // Restricted functions were called with their real arguments, not with an empty body.
  assert.ok(seen.some(([u]) => new URL(u).pathname.endsWith('/rpc/is_suspended') && new URL(u).searchParams.has('p_user')));
  assert.equal((await run({}, { token: undefined })).result, 'INCOMPLETE');
  assert.equal((await run({}, { evidence: undefined })).result, 'INCOMPLETE');
  assert.equal((await run({}, { evidence: { ...EVIDENCE, captured_at: '2026-12-17T11:00:00Z' } })).result, 'INCOMPLETE', 'stale');
});

test('R103-01: a token that is not the approved synthetic member never passes', async () => {
  for (const c of [{ sub: 'other' }, { role: 'anon' }, { is_anonymous: true }, { iss: 'https://elsewhere.supabase.co/auth/v1' }, { aud: 'x' }]) assert.equal((await run({}, { token: jwt({ ...CLAIMS, ...c }) })).result, 'FAIL', JSON.stringify(c));
  assert.equal((await run({}, { userId: undefined })).result, 'FAIL');
  assert.equal((await run({ user: null })).result, 'FAIL', 'expired or forged');
  assert.equal((await run({ user: { id: ID, role: 'authenticated', email: 'real.person@example.org' } })).result, 'FAIL', 'a real person');
  assert.equal((await run({ own: [] })).result, 'FAIL', 'the database does not see the member');
  assert.equal((await run({ moderator: true })).result, 'FAIL', 'a privileged account');
});

test('R103-02: only the exact "not enabled" answer plus database evidence counts for GraphQL', async () => {
  const result = async graphql => (await run({ graphql })).result;
  assert.equal(await result(() => json(200, { data: { __typename: 'Query' } })), 'FAIL');
  assert.equal(await result(q => q.includes('__typename') ? json(200, { errors: [{ message: 'introspection is disabled' }] }) : json(200, { data: { listingsCollection: { edges: [] } } })), 'FAIL', 'introspection off, data on');
  for (const answer of [() => json(404, {}), () => json(400, { errors: [{ message: 'syntax error' }] }), () => json(200, { errors: [{ message: 'introspection is disabled' }] }), () => json(401, {}), () => json(200, { data: null, errors: [{ message: 'Unknown field' }] })])
    assert.equal(await result(answer), 'INCOMPLETE');
  assert.equal((await run({}, { evidence: { ...EVIDENCE, extensions: ['plpgsql', 'pg_graphql'] } })).result, 'FAIL');
  assert.equal((await run({}, { evidence: { ...EVIDENCE, graphql_functions: [{ signature: 'graphql_public.graphql', placeholder: false }] } })).result, 'FAIL');
});

test('R103-03: an exposed schema, a public wrapper or an untried private function never passes', async () => {
  assert.equal((await run({ served: ['public', 'private'] })).result, 'FAIL');
  assert.equal((await run({ served: ['public', 'reporting'] })).result, 'FAIL', 'an unexpected extra schema');
  assert.equal((await run({ wrappers: ['suspended_user_ids'] })).result, 'FAIL');
  assert.equal((await run({}, { evidence: { ...EVIDENCE, private_callable: [...EVIDENCE.private_callable, { name: 'new_helper', args: [] }] } })).result, 'FAIL');
  assert.equal((await run({}, { evidence: { ...EVIDENCE, private_callable: [{ name: 'is_suspended', args: ['p_account'] }] } })).result, 'FAIL', 'arguments changed');
  assert.equal((await run({ refusal: { code: 'PGRST106', message: 'no' } })).result, 'INCOMPLETE', 'refused, but the served schemas are not named');
});

test('no answer, server errors and bad keys never pass; secret keys are refused before any request', async () => {
  assert.equal((await run({}, { fetchImpl: async () => { throw new Error('blocked'); } })).result, 'INCOMPLETE');
  assert.equal((await run({}, { fetchImpl: async () => json(503, {}) })).result, 'INCOMPLETE');
  assert.equal((await run({}, { fetchImpl: async () => json(401, { message: 'Invalid API key' }) })).result, 'FAIL');
  const service = jwt({ role: 'service_role' });
  for (const input of [{ key: 'sb_secret_x' }, { key: service }, { key: 'k', token: service }, { key: undefined }])
    await assert.rejects(run({}, { ...input, fetchImpl: () => assert.fail('no request expected') }));
});

const requests = async (over, input) => { const seen = [], r = await run({ ...over, seen }, input); return { r, seen, rpc: seen.filter(([u, , member]) => member && u.includes('/rpc/')).length }; };

test('R106-04: incomplete, empty, null, stale or foreign evidence is refused before any request', async () => {
  const bad = { 'no evidence': undefined, 'null': null, 'empty object': {}, 'a list': [], 'text': 'ok' };
  for (const key of Object.keys(EVIDENCE)) { bad[`${key} missing`] = { ...EVIDENCE, [key]: undefined }; bad[`${key} null`] = { ...EVIDENCE, [key]: null }; }
  for (const key of ['extensions', 'graphql_functions', 'private_callable']) bad[`${key} empty`] = { ...EVIDENCE, [key]: [] };
  for (const key of ['anon_public_functions', 'public_views']) for (const v of ['0', false, '', [], -1, 0.5, 1]) bad[`${key} = ${JSON.stringify(v)}`] = { ...EVIDENCE, [key]: v };
  for (const v of ['2026-12-18T11:59:59Z', '2026-12-19T12:06:00Z', 'yesterday', 1766142000000, '']) bad[`captured_at = ${v}`] = { ...EVIDENCE, captured_at: v };
  for (const v of ['7692131729119822238', 7692131729119822239, '']) bad[`system_identifier = ${v}`] = { ...EVIDENCE, system_identifier: v };
  for (const v of ['false', 0, true]) bad[`anon_private_usage = ${v}`] = { ...EVIDENCE, anon_private_usage: v };
  bad['graphql twice'] = { ...EVIDENCE, graphql_functions: [...EVIDENCE.graphql_functions, { signature: 'graphql.resolve', placeholder: true }] };
  bad['placeholder is text'] = { ...EVIDENCE, graphql_functions: [{ signature: 'graphql_public.graphql', placeholder: 'true' }] };
  for (const [label, evidence] of Object.entries(bad)) { const { r, seen } = await requests({}, { evidence }); assert.notEqual(r.result, 'PASS', label); assert.equal(seen.length, 0, `${label}: ${seen.length} requests`); }
});

test('R106-04: before and after the migration need different, exact lists', async () => {
  assert.deepEqual([inventory('before').length, inventory('after').length], [13, 17]);   // after: incl. R-18's confirmed_member_ids
  assert.equal((await run({}, { phase: 'before', evidence: BEFORE })).result, 'PASS');
  for (const [phase, evidence] of [['before', EVIDENCE], ['after', BEFORE], ['before', { ...BEFORE, fast_rules_active: true }], ['after', { ...EVIDENCE, fast_rules_active: false }],
    ['before', { ...BEFORE, private_callable: BEFORE.private_callable.slice(1) }], ['after', { ...EVIDENCE, private_callable: EVIDENCE.private_callable.slice(1) }],
    ['after', { ...EVIDENCE, private_callable: [...EVIDENCE.private_callable, EVIDENCE.private_callable[0]] }], [undefined, EVIDENCE], ['later', EVIDENCE]]) {
    const { r, seen } = await requests({}, { phase, evidence }); assert.notEqual(r.result, 'PASS'); assert.equal(seen.length, 0);
  }
});

test('R106-05: the first identity or privilege failure ends the run', async () => {
  // The reviewer saw 34 signed-in function calls after an identity mismatch. Now: none.
  const cases = [
    [{}, { token: jwt({ ...CLAIMS, sub: 'other' }) }, 0, 0], [{}, { userId: 'x' }, 0, 0], [{ user: null }, {}, 1, 0],
    [{ user: { id: '22222222-2222-4222-8222-222222222222', role: 'authenticated', email: EMAIL } }, {}, 1, 0], [{ user: { id: ID, role: 'authenticated', email: 'real.person@example.org' } }, {}, 1, 0],
    [{ own: [] }, {}, 2, 0], [{ own: [{ id: ID }, { id: 'other' }] }, {}, 2, 0], [{ moderator: true }, {}, 3, 1]];
  for (const [over, input, total, rpc] of cases) { const got = await requests(over, input); assert.equal(got.r.result, 'FAIL'); assert.match(got.r.stopped, /identity|privilege/); assert.deepEqual([got.seen.length, got.rpc], [total, rpc], JSON.stringify([over, Object.keys(input)])); }
  const unreachable = []; await run({}, { fetchImpl: async u => { unreachable.push(u); throw new Error('blocked'); } }); assert.equal(unreachable.length, 1, 'no answer also ends the run');
});

test('the probe cannot change anything', async () => {
  const { seen, r } = await requests({}); assert.equal(r.result, 'PASS');
  for (const [url, method, , body] of seen) if (method !== 'GET') { assert.ok(method === 'POST' && url.endsWith('/graphql/v1')); assert.doesNotMatch(body, /mutation|subscription/); }
  assert.ok(seen.filter(([u]) => u.includes('/rpc/')).every(([, method]) => method === 'GET'));
  // With private exposed, not one function in it is called.
  const open = await requests({ served: ['public', 'private'] }); assert.equal(open.r.result, 'FAIL'); assert.match(open.r.stopped, /schema private/);
  assert.ok(open.seen.every(([u]) => !/\/rpc\/(?!am_i_)/.test(u)));
});
