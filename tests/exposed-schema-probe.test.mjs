import test from 'node:test';
import assert from 'node:assert/strict';
import { probe } from '../scripts/acceptance/exposed-schema-probe.mjs';

const json = (status, body) => new Response(JSON.stringify(body), { status });
/** A stand-in for the API; `served` are the schemas it answers for. */
const api = (served = ['public'], graphql = false, seen = []) => async (url, init) => {
  seen.push(url); const path = new URL(url).pathname, schema = init.headers['Accept-Profile'] ?? init.headers['Content-Profile'] ?? 'public';
  if (path === '/graphql/v1') return graphql ? json(200, { data: { __schema: { queryType: { name: 'Query' } } } }) : json(404, { message: 'none' });
  if (!served.includes(schema)) return json(406, { code: 'PGRST106', message: `The schema must be one of the following: ${served.join(', ')}` });
  if (path.includes('/rpc/')) return schema === 'public' ? json(404, { code: 'PGRST202' }) : json(200, ['an-id']);
  return json(200, []);
};

test('passes only when every closed schema is refused, signed in and signed out', async () => {
  const seen = [], ok = await probe({ key: 'k', token: 't', fetchImpl: api(['public'], false, seen) });
  assert.equal(ok.result, 'PASS'); assert.equal(ok.lines.find(l => l.served)?.served, 'public');
  assert.ok(seen.every(u => u.startsWith('https://uptjcspizukpjcoayhtn.supabase.co/')));
  assert.equal((await probe({ key: 'k', fetchImpl: api() })).result, 'INCOMPLETE', 'signed-out only');
});

test('an exposed schema, a working GraphQL endpoint or no answer never passes', async () => {
  assert.equal((await probe({ key: 'k', token: 't', fetchImpl: api(['public', 'private']) })).result, 'FAIL');
  assert.equal((await probe({ key: 'k', token: 't', fetchImpl: api(['public'], true) })).result, 'FAIL');
  assert.equal((await probe({ key: 'k', token: 't', fetchImpl: async () => { throw new Error('blocked'); } })).result, 'INCOMPLETE');
  assert.equal((await probe({ key: 'k', token: 't', fetchImpl: async () => json(503, {}) })).result, 'INCOMPLETE');
  assert.equal((await probe({ key: 'k', token: 't', fetchImpl: async () => json(401, { message: 'Invalid API key' }) })).result, 'FAIL', 'a bad key proves nothing');
});

test('secret and service keys are refused before any request', async () => {
  const service = `x.${Buffer.from('{"role":"service_role"}').toString('base64url')}.y`;
  for (const input of [{ key: 'sb_secret_x' }, { key: service }, { key: 'k', token: service }, {}])
    await assert.rejects(probe({ ...input, fetchImpl: () => assert.fail('no request expected') }));
});
