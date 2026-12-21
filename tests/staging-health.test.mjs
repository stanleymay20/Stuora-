import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkStagingHealth, main, STAGING_URL, STAGING_WEB_URL } from '../scripts/ops/staging-health.mjs';

const env = { GISMATE_STAGING_URL: STAGING_URL, GISMATE_STAGING_PUBLISHABLE_KEY: 'sb_publishable_test_fixture' };
const html = '<!doctype html><html><head><title>GISMATE</title></head><body><div id="gismate-boot">Loading GISMATE…</div></body></html>';
const responseFor = (url, opts = {}) => url === STAGING_WEB_URL + '/' ?
  new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }) :
  new Response(null, { status: 200 });

test('staging health uses only three fixed read-only endpoints, no member/provider traffic, no web credentials', async () => {
  const calls = [];
  const result = await checkStagingHealth(env, { fetchImpl: async (url, opts) => { calls.push({ url, opts }); return responseFor(url); } });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.map(x => [x.url, x.opts.method]), [
    [STAGING_URL + '/auth/v1/health', 'GET'],
    [STAGING_URL + '/rest/v1/listings?select=id&limit=1', 'HEAD'],
    [STAGING_WEB_URL + '/', 'GET'],
  ]);
  assert.equal(calls[0].opts.headers.apikey, env.GISMATE_STAGING_PUBLISHABLE_KEY);
  assert.deepEqual(calls[2].opts.headers, { accept: 'text/html' });
  assert.ok(calls.every(c => c.opts.redirect === 'error' && c.opts.cache === 'no-store' && c.opts.signal instanceof AbortSignal));
  assert.doesNotMatch(JSON.stringify(result), /sb_publishable_test_fixture|gismate-boot/);
});

test('missing, privileged or fake-host config refuses before any request', async () => {
  for (const config of [{}, { ...env, GISMATE_STAGING_URL: 'https://mljmifovcthvtuquvyzf.supabase.co' }, { ...env, GISMATE_STAGING_URL: STAGING_URL + '/' }, { ...env, GISMATE_STAGING_URL: 'https://host.invalid/' + STAGING_URL }, { ...env, GISMATE_STAGING_PUBLISHABLE_KEY: '' }, { ...env, GISMATE_STAGING_PUBLISHABLE_KEY: 'sb_secret_fixture' }, { ...env, GISMATE_STAGING_PUBLISHABLE_KEY: 'legacy.jwt.fixture' }]) {
    let calls = 0;
    const r = await checkStagingHealth(config, { fetchImpl: async () => { calls++; throw Error('should not call'); } });
    assert.equal(r.ok, false); assert.ok(r.configuration); assert.equal(calls, 0);
  }
});
for (const [service,path,status] of [
  ['auth','/auth/v1/health',401], ['auth','/auth/v1/health',503],
  ['data-api','/rest/v1/listings',401], ['data-api','/rest/v1/listings',403],
  ['data-api','/rest/v1/listings',429], ['data-api','/rest/v1/listings',500],
  ['web-shell','pages.dev/',302], ['web-shell','pages.dev/',404],
]) test(`${service} HTTP ${status} cannot be reported healthy`, async () => {
  const r = await checkStagingHealth(env, { fetchImpl: async url => url.includes(path) ? new Response(null, { status }) : responseFor(url) });
  assert.equal(r.ok, false);
  assert.equal(r.checks.find(c => c.name === service).status, status);
  assert.equal(r.checks.find(c => c.name === service).ok, false);
});
test('partial HEAD success accepted', async () => {
  const r = await checkStagingHealth(env, { fetchImpl: async url => url.includes('/rest/v1/listings') ? new Response(null, { status: 206 }) : responseFor(url) });
  assert.equal(r.ok, true);
});
for (const [name,body,contentType] of [
  ['generic page','<html><title>Other site</title></html>','text/html'],
  ['wrong content type',html,'application/json'],
  ['oversized body',html + 'a'.repeat(140 * 1024),'text/html'],
  ['missing shell','<html><title>GISMATE</title></html>','text/html'],
]) test(`${name} cannot pass web-shell check`, async () => {
  const r = await checkStagingHealth(env, { fetchImpl: async url => url === STAGING_WEB_URL + '/' ? new Response(body, { status: 200, headers: { 'content-type': contentType } }) : responseFor(url) });
  assert.equal(r.ok, false);
  assert.equal(r.checks.find(c => c.name === 'web-shell').ok, false);
});
test('network failures are sanitized and remaining checks still run', async () => {
  const r = await checkStagingHealth(env, { fetchImpl: async url => { if (url.includes('/auth/')) throw Error('synthetic private detail'); return responseFor(url); } });
  assert.equal(r.ok, false); assert.equal(r.checks.length, 3);
  assert.doesNotMatch(JSON.stringify(r), /synthetic private detail/);
});
test('controlled failure and invalid CLI arguments return nonzero without a configured key', async () => {
  const lines = [];
  const out = { log: x => lines.push(x), error: x => lines.push(x) };
  assert.equal(await main(['--simulate-failure'], {}, out), 1);
  assert.match(lines[0], /controlled notification drill/);
  assert.equal(await main(['--not-supported'], {}, out), 2);
  assert.equal(await main([], {}, out), 1);
  assert.ok(lines.some(x => /NOT CONFIGURED/.test(x)));
});

test('operations workflow remains opt-in, staging-only; notification drill cannot run backup', () => {
  const wf = readFileSync(new URL('../.github/workflows/ops-monitor.yml', import.meta.url), 'utf8');
  assert.match(wf, /vars\.GISMATE_STAGING_MONITOR_ENABLED == 'true'/);
  assert.match(wf, /github\.event_name == 'workflow_dispatch' && inputs\.simulate_health_failure/);
  assert.match(wf, /node scripts\/ops\/staging-health\.mjs --simulate-failure/);
  assert.match(wf, /vars\.GISMATE_REMOTE_BACKUP_APPROVED == 'true'/);
  assert.match(wf, /inputs\.backup && !inputs\.simulate_health_failure/);
  assert.doesNotMatch(wf, /GISMATE_PRODUCTION_(?:URL|PUBLISHABLE_KEY)|mljmifovcthvtuquvyzf/);
  assert.match(wf, /Refusing to store a backup as an artifact of a public repository/);
});
