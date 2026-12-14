import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { countLeaks } from '../scripts/acceptance/leak-scan.mjs';

const pw = ['Zq9-dummy-password-1', 'Zq9-dummy-password-2'];
// Token-shaped fixtures are assembled at runtime so no credential-like literal sits in the
// repository (secret scanners rightly flag those even when they are fake).
const fakeJwt = ['eyJ' + 'A'.repeat(24), 'B'.repeat(16), 'sig'].join('.');
const fakeBearer = ['Bearer', 'x'.repeat(32)].join(' ');
test('finds passwords, JWTs and bearer headers; ignores clean output', () => {
  assert.equal(countLeaks(pw, ['PASS ISO-1 {"jobRows":0}']), 0);
  assert.equal(countLeaks(pw, ['filled Zq9-dummy-password-2 into field']), 1);
  assert.equal(countLeaks(pw, [`token ${fakeJwt}`]), 1);
  assert.equal(countLeaks(pw, [`Authorization: ${fakeBearer}`]), 1);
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
