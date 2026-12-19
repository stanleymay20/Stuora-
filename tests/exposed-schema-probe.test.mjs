import test from 'node:test';
import assert from 'node:assert/strict';
import { PRIVATE_FUNCTIONS, probe } from '../scripts/acceptance/exposed-schema-probe.mjs';

const ID = '11111111-1111-4111-8111-111111111111', HOST = 'https://uptjcspizukpjcoayhtn.supabase.co', EMAIL = 'qa-member-a-run1@qa.gismate.invalid';
const jwt = c => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;
const CLAIMS = { iss: `${HOST}/auth/v1`, aud: 'authenticated', role: 'authenticated', sub: ID };
const now = new Date('2026-12-19T12:00:00Z');
const EVIDENCE = { captured_at: '2026-12-19T11:00:00Z', extensions: ['plpgsql'], graphql_functions: [{ signature: 'graphql_public.graphql', placeholder: true }], anon_private_usage: false, anon_public_functions: 0, public_views: 0,
  private_callable: Object.entries(PRIVATE_FUNCTIONS).map(([name, a]) => ({ name, args: Object.keys(a) })) };
const json = (status, body) => new Response(JSON.stringify(body), { status });
const DISABLED = { errors: [{ message: 'pg_graphql extension is not enabled.' }] };

/** A stand-in for the hosted API; each test changes one thing. */
const api = ({ served = ['public', 'graphql_public'], graphql = () => json(200, DISABLED), user = { id: ID, role: 'authenticated', email: EMAIL }, own = [{ id: ID }], moderator = false, refusal, wrappers = [], seen = [] } = {}) => async (url, init) => {
  seen.push([url, init.body]); const path = new URL(url).pathname, member = 'Authorization' in init.headers, schema = init.headers['Accept-Profile'] ?? init.headers['Content-Profile'] ?? 'public';
  if (path === '/graphql/v1') return graphql(JSON.parse(init.body).query);
  if (path === '/auth/v1/user') return user ? json(200, user) : json(403, { code: 'bad_jwt' });
  if (!served.includes(schema)) return json(406, refusal ?? { code: 'PGRST106', message: `Invalid schema: ${schema}`, hint: `Only the following schemas are exposed: ${served.join(', ')}` });
  const fn = path.match(/\/rpc\/(.+)/)?.[1];
  if (fn?.startsWith('am_i_')) return member ? json(200, fn === 'am_i_moderator' && moderator) : json(401, { code: '42501' });
  if (fn) return schema === 'private' || wrappers.includes(fn) ? json(200, ['an-id']) : json(404, { code: 'PGRST202' });
  return json(200, path.endsWith('/profiles') ? own : []);
};
const run = (over = {}, input = {}) => probe({ key: 'k', token: jwt(CLAIMS), userId: ID, evidence: EVIDENCE, now, fetchImpl: api(over), ...input });
const failed = r => r.lines.filter(l => l.result !== 'PASS').map(l => l.check);

test('passes only with a proven member, every refusal, and fresh database evidence', async () => {
  const seen = [], ok = await run({ seen });
  assert.equal(ok.result, 'PASS', failed(ok).join('; ')); assert.equal(ok.lines.find(l => l.served)?.served, 'public, graphql_public');
  assert.ok(seen.every(([u]) => u.startsWith(HOST + '/')));
  // Restricted functions were called with their real arguments, not with an empty body.
  assert.ok(seen.some(([u, b]) => u.endsWith('/rpc/is_suspended') && 'p_user' in JSON.parse(b)));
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
  assert.equal((await run({}, { evidence: { ...EVIDENCE, extensions: ['pg_graphql'] } })).result, 'FAIL');
  assert.equal((await run({}, { evidence: { ...EVIDENCE, graphql_functions: [{ placeholder: false }] } })).result, 'FAIL');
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
