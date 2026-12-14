import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOSTS, assertAllowed, localChecks, preflight, probe } from '../scripts/acceptance/preflight.mjs';

test('only staging hosts are contacted; production and Scroll University are refused', () => {
  for (const h of HOSTS) assert.doesNotThrow(() => assertAllowed(h));
  assert.throws(() => assertAllowed('mljmifovcthvtuquvyzf.supabase.co'), /not staging/);
  assert.throws(() => assertAllowed('wkovydojjpjncyjxkail.supabase.co'), /not staging/);
  assert.throws(() => assertAllowed('example.com'), /allowlist/);
});

test('probes send no credentials, only GET, and treat any HTTP status as reachable', async () => {
  const seen = [];
  const fake = async (url, init) => { seen.push({ url, init }); return { status: 401 }; };
  const r = await probe(HOSTS[0], fake);
  assert.deepEqual(r, { host: HOSTS[0], status: 401 });
  assert.equal(seen[0].init.method, 'GET');
  assert.equal(seen[0].init.credentials, 'omit');
  assert.deepEqual(seen[0].init.headers, {});
  assert.equal(seen[0].init.body, undefined);
  assert.equal((await probe(HOSTS[0], async () => { throw new Error('dns'); })).status, 0);
});

test('local checks never read file contents and require 0600 once files exist', () => {
  const none = localChecks('p3b1214', { exists: () => false, ignored: () => true });
  assert.ok(none.every(l => l.ok));
  const loose = localChecks('p3b1214', { exists: () => true, mode: () => '644', ignored: () => true });
  assert.equal(loose.filter(l => !l.ok).length, 2);
  assert.equal(localChecks('', { ignored: () => false })[0].ok, false);
  assert.throws(() => localChecks('../etc', { ignored: () => true }), /run id/);
});

test('overall result fails when a host is unreachable', async () => {
  const r = await preflight('p3b1214', { fetch: async () => { throw new Error('blocked'); }, exists: () => false, ignored: () => true });
  assert.equal(r.ok, false);
  assert.ok(r.lines.some(l => l.detail === 'unreachable'));
});
