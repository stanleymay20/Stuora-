import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
const module = { exports: {} };
runInNewContext(ts.transpileModule(readFileSync('src/community/employerNotice.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { module, exports: module.exports });
const { employerErrorNotice: n } = module.exports;

test('validation errors surface the server sentence', () => {
  assert.equal(n({ code: '22023', message: "Use the organisation's own work email domain" }, false, 'action'), "Use the organisation's own work email domain.");
  assert.equal(n({ code: '22023', message: 'Check legal name and confirmed work domain' }, false, 'action'), 'Check legal name and confirmed work domain.');
});
test('unsafe or oversized server text is never echoed', () => {
  for (const message of ['<script>x</script>', 'a'.repeat(121), 'id=00000000-0000-0000-0000-000000000001; token=abc', ''])
    assert.doesNotMatch(n({ code: '22023', message }, false, 'action'), /script|token|0000|aaaa/);
});
test('closed window / ineligible account explains the situation instead of a generic failure', () => {
  const member = n({ code: '42501', message: 'insufficient_privilege' }, false, 'status');
  assert.match(member, /not open right now/); assert.match(member, /confirmed email/);
  assert.match(n({ code: '42501', message: 'insufficient_privilege' }, true, 'status'), /Employer review is not open/);
  assert.equal(n({ code: '42501', message: 'This vacancy is not currently available' }, false, 'action'), 'This vacancy is not currently available.');
});
test('transport failures and other codes stay distinct', () => {
  assert.match(n(null, false, 'status'), /Could not reach GISMATE/);
  assert.match(n({ message: 'TypeError: Failed to fetch' }, false, 'status'), /Could not reach GISMATE/);
  assert.match(n({ code: 'P0001', message: 'x' }, true, 'action'), /Decision not saved/);
  assert.match(n({ code: 'P0001', message: 'x' }, false, 'action'), /Request not sent/);
  assert.match(n({ code: 'PGRST301', message: 'x' }, false, 'status'), /Could not confirm the latest status/);
});

test('every fixed sentence the helper returns has a German translation (mapped in EmployerPanel)', () => {
  const helper = readFileSync('src/community/employerNotice.ts', 'utf8');
  const panel = readFileSync('src/community/EmployerPanel.tsx', 'utf8');
  const fixed = [...helper.matchAll(/'([A-Z][^']*\.)'/g)].map(m => m[1]).filter(s => s.includes(' '));
  assert.ok(fixed.length >= 6);
  for (const sentence of fixed) assert.ok(panel.includes(JSON.stringify(sentence)), `not mapped: ${sentence}`);
});
