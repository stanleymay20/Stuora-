// Fails if the package drifts from "live baseline + origin lines only", or if the
// baseline/rollback files stop matching the git blobs recorded for the live sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const dir = 'deploy/edge-origin-20261213';
const walk = d => readdirSync(d).flatMap(n => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]);

test('package files are reproducible from baseline.tsv', () => {
  execFileSync('python3', [`${dir}/build.py`, '--check'], { stdio: 'pipe' });
});
test('every baseline file is the recorded live blob (rollback package)', () => {
  for (const line of readFileSync(`${dir}/baseline.tsv`, 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [fn, path, blob] = line.split('\t');
    assert.equal(execFileSync('git', ['hash-object', `${dir}/baseline/${fn}/${path}`]).toString().trim(), blob, `${fn}/${path}`);
  }
});
test('patched differs from baseline only in origin lines', () => {
  const allowed = [/appOrigins|Cloudflare Pages site|^\/\/ Keep preview subdomains and unrelated projects outside this exception\.$|stable alias of the employer QA preview|preview hash subdomains|origins\.add\("https:\/\/qa-employer-e04\.gismate-staging\.pages\.dev"\);/,
    /^\/\/ Exact browser origins|^\/\/ employer QA preview alias|^const (allowedOrigin|webOrigin)s = new Set\(/,
    /^\s*if \(origin (&&|!== null &&) !?(allowedOrigin|webOrigin)s\.has\(origin\)\)/,
    /^\s*if \(origin (&&|===|!==)\s*(origin ?(===|!==) ?)?(allowedOrigin|webOrigin)\)|^\s*if \(origin === allowedOrigin\)/];
  let changed = 0;
  for (const p of walk(`${dir}/baseline`)) {
    const q = p.replace('/baseline/', '/patched/');
    const a = readFileSync(p, 'utf8').split('\n'), b = readFileSync(q, 'utf8').split('\n');
    const sa = new Set(a), sb = new Set(b);
    for (const l of [...a.filter(x => !sb.has(x)), ...b.filter(x => !sa.has(x))]) {
      changed++;
      assert.ok(allowed.some(r => r.test(l)), `unexpected change in ${q}: ${l}`);
    }
  }
  assert.equal(changed, 4 * 6 + 3 * 7, 'exact number of changed lines');
  assert.deepEqual(walk(`${dir}/baseline`).map(p => p.replace('/baseline/', '/')).sort(),
    walk(`${dir}/patched`).map(p => p.replace('/patched/', '/')).sort(), 'same file set');
});
test('the package never contains the repository-only changes Codex flagged', () => {
  for (const p of walk(`${dir}/patched`)) {
    const t = readFileSync(p, 'utf8');
    assert.doesNotMatch(t, /take_ticketmaster_slot/, p);
    assert.doesNotMatch(t, /validSender|does not advertise AUTH PLAIN/, p);
    assert.doesNotMatch(t, /singleSecretOrigins|STAGING_PAGES_ORIGINS/, p);
  }
  const gfi = f => readFileSync(`${dir}/patched/group-file-intake/listing-photo-intake/${f}`, 'utf8');
  assert.match(gfi('core.ts'), /MAX_INPUT_BYTES = 5 \* 1024 \* 1024;/);
  assert.match(gfi('imagePreflight.ts'), /MAX_DECODED_PIXELS = 16_000_000;/);
  assert.match(gfi('releaseGate.ts'), /TRUSTED_MEDIA_WRITES_COMPILED_IN = false;/);
  assert.match(readFileSync(`${dir}/patched/group-file-intake/group-file-intake/index.ts`, 'utf8'), /GROUP_FILE_UPLOADS_COMPILED_IN = false;/);
  assert.match(readFileSync(`${dir}/patched/group-file-download/index.ts`, 'utf8'), /GROUP_FILE_DOWNLOADS_COMPILED_IN = false;/);
});
