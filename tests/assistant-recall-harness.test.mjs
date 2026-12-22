import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { classify, summarise } from '../scripts/acceptance/assistant-recall.mjs';

const ids = { a: 'id-a', b: 'id-b', c: 'id-c' };
const ok = results => ({ source: 'groq', results: results.map(id => ({ id })) });
test('a 429 is throttled, never a success; other failures are errors', () => {
  assert.equal(classify(429, { code: 'RATE_LIMIT' }, { expect: ['a'] }, ids).outcome, 'throttled');
  assert.equal(classify(503, { code: 'QUOTA' }, { expect: ['a'] }, ids).outcome, 'error');
  assert.equal(classify(200, { results: 'x' }, { expect: ['a'] }, ids).outcome, 'error');
});
test('success needs every expected item; any-mode needs one; forbidden makes it imprecise', () => {
  assert.equal(classify(200, ok(['id-a']), { expect: ['a', 'b'] }, ids).outcome, 'miss');
  assert.equal(classify(200, ok(['id-a', 'id-b']), { expect: ['a', 'b'] }, ids).outcome, 'success');
  assert.equal(classify(200, ok(['id-b']), { expect: ['a', 'b'], any: true }, ids).outcome, 'success');
  assert.equal(classify(200, ok(['id-a', 'id-c']), { expect: ['a'], forbid: ['c'] }, ids).outcome, 'imprecise');
  assert.equal(classify(200, ok([]), { expect: [] }, ids).outcome, 'success');
  assert.equal(classify(200, ok(['id-a']), { expect: [] }, ids).outcome, 'miss');
  assert.equal(classify(200, ok(['zzz']), { expect: ['a'] }, ids).unknown, 1);
});
test('summary keeps throttled and sources apart', () => {
  const s = summarise([{ case: 'x', outcome: 'success', source: 'groq' }, { case: 'x', outcome: 'throttled' }, { case: 'x', outcome: 'success', source: 'rules' }]);
  assert.deepEqual(s.x, { attempts: 3, success: 2, miss: 0, imprecise: 0, throttled: 1, error: 0, unknown_ids: 0, sources: { groq: 1, rules: 1 } });
});
test('every case refers only to fixture keys', () => {
  const { listings, cases } = JSON.parse(readFileSync(new URL('../scripts/acceptance/assistant-recall-cases.json', import.meta.url), 'utf8'));
  const keys = new Set(listings.map(l => l.key));
  for (const c of cases) for (const k of [...(c.expect ?? []), ...(c.forbid ?? [])]) assert.ok(keys.has(k), `${c.id}: ${k}`);
});
