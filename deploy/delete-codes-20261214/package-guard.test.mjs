// Guard for the #76 delete-account package (staging only, NOT deployed).
// baseline = live staging v16 (Codex verified 4/4 SHA-256 on 13 Dec); patched = baseline with exactly
// core.ts and index.ts replaced by PR #76 (e010e8e). Rollback = deploy baseline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = 'deploy/delete-codes-20261214/';
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const gitBlob = path => { const b = readFileSync(path); return createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); };
const manifest = readFileSync(root + 'MANIFEST.tsv', 'utf8').trim().split('\n').slice(1).map(l => l.split('\t'));

test('every file matches the manifest', () => {
  assert.equal(manifest.length, 8);
  for (const [side, file, hash, bytes] of manifest) {
    assert.equal(sha(root + side + '/' + file), hash, `${side}/${file}`);
    assert.equal(readFileSync(root + side + '/' + file).length, Number(bytes));
  }
});

test('baseline is the live v16 package recorded and verified in deploy/edge-origin-20261213', () => {
  const live = readFileSync('deploy/edge-origin-20261213/MANIFEST.tsv', 'utf8').split('\n').map(l => l.split('\t'))
    .filter(r => r[0] === 'patched' && r[1] === 'delete-account');
  assert.equal(live.length, 4);
  for (const [, , file, hash] of live) assert.equal(sha(root + 'baseline/' + file), hash, file);
});

test('only core.ts and index.ts change, and they are exactly PR #76 (e010e8e)', () => {
  const changed = manifest.filter(([side]) => side === 'patched')
    .filter(([, file, hash]) => manifest.find(([s, f]) => s === 'baseline' && f === file)[2] !== hash).map(([, f]) => f);
  assert.deepEqual(changed.sort(), ['delete-account/core.ts', 'delete-account/index.ts']);
  assert.equal(gitBlob(root + 'patched/delete-account/core.ts'), '39ec35988a75392484ba53b9890ead3ba44a5fb7');
  assert.equal(gitBlob(root + 'patched/delete-account/index.ts'), '35674d46ffa3d4aeb0a89fa22e5d05adf801e27e');
});
