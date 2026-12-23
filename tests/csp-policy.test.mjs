import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cloudflareHeaders } from '../scripts/web-postexport.mjs';
import { enforcedPolicy } from './csp-server.mjs';
import { judge } from './csp-teardown.mjs';

test('the enforced policy is the deployed one; only the test backend is added', () => {
  const deployed = cloudflareHeaders().split('\n').find(l => l.includes('Content-Security-Policy')).replace(/^[^:]+: */, '').trim();
  const enforced = enforcedPolicy(cloudflareHeaders());
  assert.equal(enforced.replaceAll(' https://stuora-test.invalid', '').replaceAll(' wss://stuora-test.invalid', '').replace('; report-uri /__csp-report', ''), deployed);
  assert.ok(!/unsafe-eval/.test(enforced) && /script-src 'self';/.test(enforced), 'scripts only from the app itself');
  assert.throws(() => enforcedPolicy('/*\n  X-Frame-Options: DENY'), /no content security policy/);
});
test('the result is only good when the deliberate violation was seen and nothing else', () => {
  const report = uri => JSON.stringify({ 'csp-report': { 'document-uri': uri, 'effective-directive': 'script-src-elem', 'blocked-uri': 'inline' } });
  const control = report('http://127.0.0.1:4173/__csp-control');
  assert.equal(judge([control]), 1);
  assert.throws(() => judge([]), /blind/);
  assert.throws(() => judge([control, report('http://127.0.0.1:4173/?stuora=jobs')]), /1 content security policy violation/);
});

test('Cloudflare and Vercel send the same policy; requests may go only to the app, Supabase and the page\'s own blobs', () => {
  const cloudflare = cloudflareHeaders().split('\n').find(l => l.includes('Content-Security-Policy')).replace(/^[^:]+: */, '').trim();
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).headers.flatMap(h => h.headers).find(h => h.key.startsWith('Content-Security-Policy')).value;
  assert.equal(vercel, cloudflare);
  // blob: = a picked photo, shrunk in the page and read back before upload. Without it photo upload fails once enforced.
  assert.match(cloudflare, /connect-src 'self' blob: https:\/\/\*\.supabase\.co wss:\/\/\*\.supabase\.co;/);
});
