import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { countLeaks } from '../scripts/acceptance/leak-scan.mjs';

const pw = ['Zq9-dummy-password-1', 'Zq9-dummy-password-2'];
test('finds passwords, JWTs and bearer headers; ignores clean output', () => {
  assert.equal(countLeaks(pw, ['PASS ISO-1 {"jobRows":0}']), 0);
  assert.equal(countLeaks(pw, ['filled Zq9-dummy-password-2 into field']), 1);
  assert.equal(countLeaks(pw, ['token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig']), 1);
  assert.equal(countLeaks(pw, ['Authorization: Bearer sb_secret_abcdefghijklmnopqrstuvwxyz']), 1);
});
test('the command scans nested artefacts and prints only a count', () => {
  const m = join(mkdtempSync(join(tmpdir(), 'leak-m-')), 'm.json');
  writeFileSync(m, JSON.stringify({ accounts: pw.map(password => ({ password })) }));
  const d = mkdtempSync(join(tmpdir(), 'leak-a-'));
  writeFileSync(join(d, 'out.txt'), 'clean');
  const nested = mkdtempSync(join(d, 'tr-')); writeFileSync(join(nested, 'error-context.md'), `value ${pw[0]}`);
  const out = execFileSync('node', ['scripts/acceptance/leak-scan.mjs', m, join(d, 'out.txt'), join(d, 'missing'), nested], { encoding: 'utf8' });
  assert.equal(out, '1');
  assert.ok(!out.includes('Zq9'));
});
