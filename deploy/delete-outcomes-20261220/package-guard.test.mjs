// Guard for the delete-account package with confirmed outcomes (staging only, NOT deployed).
// baseline = live staging v17, read back on 20 December 2026: identical to delete-codes-20261214/patched.
// patched = the reviewed source in supabase/functions. Rollback = deploy baseline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = 'deploy/delete-outcomes-20261220/';
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const rows = path => readFileSync(path, 'utf8').trim().split('\n').slice(1).map(l => l.split('\t'));
const manifest = rows(root + 'MANIFEST.tsv');
const side = name => Object.fromEntries(manifest.filter(r => r[0] === name).map(r => [r[1], r[2]]));

test('every file matches the manifest', () => {
  assert.equal(manifest.length, 8);
  for (const [kind, file, hash, bytes] of manifest) {
    assert.equal(sha(`${root}${kind}/${file}`), hash, `${kind}/${file}`);
    assert.equal(readFileSync(`${root}${kind}/${file}`).length, Number(bytes));
  }
});
test('baseline is the package deployed as v17', () => {
  const v17 = rows('deploy/delete-codes-20261214/MANIFEST.tsv').filter(r => r[0] === 'patched');
  assert.equal(v17.length, 4);
  for (const [, file, hash] of v17) assert.equal(side('baseline')[file], hash, file);
});
test('patched is the repository source, and only core.ts and index.ts change', () => {
  const before = side('baseline'), after = side('patched');
  for (const [file, hash] of Object.entries(after)) assert.equal(sha('supabase/functions/' + file), hash, file);
  assert.deepEqual(Object.keys(after).filter(f => after[f] !== before[f]).sort(), ['delete-account/core.ts', 'delete-account/index.ts']);
});
