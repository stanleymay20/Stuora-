// The acceptance runner must never accept a failed request as isolation evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { countIfOk, ok2xx, resultIds } from './staging/evidence.ts';

test('empty results count only when the request succeeded', () => {
  assert.equal(countIfOk({ status: 200, data: [] }), 0);
  assert.equal(countIfOk({ status: 206, data: [{}] }), 1);
  for (const status of [401, 403, 404, 500, 503, -1, -2]) assert.equal(countIfOk({ status, data: [] }), null, `status ${status}`);
  assert.equal(countIfOk({ status: 200, data: { message: 'error' } }), null, 'non-array body');
  assert.equal(countIfOk({ status: 200, data: null }), null);
});

test('assistant results count only on success with a results array', () => {
  assert.deepEqual(resultIds({ status: 200, data: { results: [{ id: 'a' }, { id: 'b' }] } }), ['a', 'b']);
  assert.deepEqual(resultIds({ status: 200, data: { results: [] } }), []);
  assert.equal(resultIds({ status: 429, data: { results: [] } }), null);
  assert.equal(resultIds({ status: 200, data: { error: 'x' } }), null, 'missing results is not "no results"');
  assert.equal(resultIds({ status: 500, data: 'non-JSON' }), null);
});

test('2xx boundaries', () => {
  assert.equal(ok2xx(199), false); assert.equal(ok2xx(200), true); assert.equal(ok2xx(299), true); assert.equal(ok2xx(300), false);
});
