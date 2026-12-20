// The acceptance runner must never accept a failed request as isolation evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import { countIfOk, ok2xx, resultIds, loginRefused } from './staging/evidence.ts';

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
  for (const row of [null, {}, { id: 1 }, { id: ' ' }])
    assert.equal(resultIds({ status: 200, data: { results: [row] } }), null);
});

test('only an invalid login with no session proves refusal after deletion', () => {
  const message = { code: 400, message: 'Invalid login credentials' };
  assert.equal(loginRefused(400, message, false), true);
  assert.equal(loginRefused(400, { error_code: 'invalid_credentials' }, false), true);
  assert.equal(loginRefused(400, message, true), false);
  for (const status of [200, 401, 403, 429, 500, -1])
    assert.equal(loginRefused(status, message, false), false);
  for (const body of [null, {}, { message: 'Invalid request' }, { ...message, access_token: 'unexpected' },
    { ...message, refresh_token: 'unexpected' }, { ...message, error_code: 'over_request_rate_limit' }])
    assert.equal(loginRefused(400, body, false), false);
});

test('2xx boundaries', () => {
  assert.equal(ok2xx(199), false); assert.equal(ok2xx(200), true); assert.equal(ok2xx(299), true); assert.equal(ok2xx(300), false);
});
