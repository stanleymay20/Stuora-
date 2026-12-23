import assert from 'node:assert/strict';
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
