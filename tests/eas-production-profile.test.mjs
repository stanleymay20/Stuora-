// The store-production EAS profile is the only path to a public GISMATE build.
// It must target the production backend only, keep unqualified features off,
// and never be wired to an automatic submit. Enabling a feature here is an
// explicit, reviewed change to this test.
import { readFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { assertEasBuildProfile } from '../scripts/eas-build-profile.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const eas = JSON.parse(readFileSync('eas.json', 'utf8'));
const prod = eas.build['store-production'];

test('store-production targets the production backend with its own EAS environment', () => {
  assert.ok(prod, 'store-production profile exists');
  assert.equal(prod.extends, undefined, 'does not inherit staging settings');
  assert.equal(prod.environment, 'production');
  assert.equal(prod.distribution, 'store');
  assert.equal(prod.env.EXPO_PUBLIC_STUORA_ENV, 'production');
  assert.equal(prod.env.EXPO_PUBLIC_SUPABASE_URL, 'https://mljmifovcthvtuquvyzf.supabase.co');
  assert.equal(prod.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, undefined, 'the key comes from the EAS production environment');
  assert.equal(prod.android.buildType, 'app-bundle');
});

test('features without production clearance stay off', () => {
  assert.equal(prod.env.EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS, 'disabled', 'Adzuna licence / BA partnership not in place');
  for (const flag of ['EXPO_PUBLIC_STUORA_GROUP_FILES', 'EXPO_PUBLIC_STUORA_GROUP_UPLOADS', 'EXPO_PUBLIC_STUORA_GROUP_DOCUMENT_UPLOADS'])
    assert.equal(prod.env[flag], undefined, flag);
  assert.equal(prod.env.EXPO_PUBLIC_STUORA_AI_ASSISTANT, 'disabled');
  assert.equal(prod.env.EXPO_PUBLIC_STUORA_CITY_LOOKUP, 'disabled');
  assert.equal(prod.env.EXPO_PUBLIC_STUORA_LISTING_PHOTOS, 'disabled');
});

test('no staging profile can reach production, and nothing submits production builds automatically', () => {
  for (const [name, profile] of Object.entries(eas.build)) {
    if (name === 'store-production') continue;
    assert.notEqual(profile.env?.EXPO_PUBLIC_STUORA_ENV, 'production', name);
    assert.doesNotMatch(JSON.stringify(profile), /mljmifovcthvtuquvyzf/, name);
  }
  assert.equal(eas.submit?.['store-production'], undefined, 'no submit profile: store submission is a manual owner step');
  if (existsSync('.eas/workflows'))
    for (const f of readdirSync('.eas/workflows'))
      assert.doesNotMatch(readFileSync(`.eas/workflows/${f}`, 'utf8'), /store-production/, f);
});

const stage = { mode: 'staging', url: eas.build['play-internal'].env.EXPO_PUBLIC_SUPABASE_URL };
const production = { mode: 'production', url: prod.env.EXPO_PUBLIC_SUPABASE_URL };
const profiles = ['play-internal', 'testflight', 'ios-simulator', 'device-test-android'];

test('ordinary EAS builds invoke the canonical backend and legal gate after install', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(pkg.scripts['eas-build-post-install'], 'node --experimental-strip-types scripts/check-eas-build.mjs');
  assert.equal(pkg.scripts['check:environment'], 'node scripts/check-environment.mjs');
});

test('EAS profile isolation rejects missing, unknown or mismatched modes and exact target URLs', () => {
  for (const profile of profiles) {
    assert.doesNotThrow(() => assertEasBuildProfile(profile, stage, {}));
    for (const invalid of [production, { ...stage, url: production.url }, { ...stage, url: 'https://abcdefghijklmnopqrst.supabase.co' }, { ...stage, mode: 'development' }])
      assert.throws(() => assertEasBuildProfile(profile, invalid, {}), /approved staging/);
  }
  assert.doesNotThrow(() => assertEasBuildProfile('store-production', production, prod.env));
  assert.throws(() => assertEasBuildProfile('store-production', stage, prod.env), /approved production/);
  for (const profile of [undefined, '', 'production', 'constructor', '__proto__'])
    assert.throws(() => assertEasBuildProfile(profile, stage, {}), /unrecognized or missing/);
  for (const key of ['EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS', 'EXPO_PUBLIC_STUORA_CITY_LOOKUP', 'EXPO_PUBLIC_STUORA_AI_ASSISTANT', 'EXPO_PUBLIC_STUORA_LISTING_PHOTOS'])
    for (const value of [undefined, 'enabled'])
      assert.throws(() => assertEasBuildProfile('store-production', production, { ...prod.env, [key]: value }), new RegExp(key));
});

test('exact EAS hook command refuses missing production legal facts and permits only qualified configuration', t => {
  // A fresh cwd and explicit process variables prevent credentials/.env files from influencing the test.
  const cwd = mkdtempSync(join(tmpdir(), 'gismate-eas-gate-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const script = resolve('scripts/check-eas-build.mjs');
  const base = {
    PATH: process.env.PATH,
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    EAS_BUILD_PROFILE: 'store-production',
    ...prod.env,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_fixture',
    EXPO_PUBLIC_STUORA_WEB_ORIGIN: 'https://students.fixture.invalid-domain.org',
  };
  const reviewedTestOnly = {
    EXPO_PUBLIC_STUORA_OPERATOR_NAME: 'Fixture operator',
    EXPO_PUBLIC_STUORA_OPERATOR_ADDRESS: 'Fixture street 1, 12345 Fixture town',
    EXPO_PUBLIC_STUORA_OPERATOR_EMAIL: 'ops@fixture.invalid',
    EXPO_PUBLIC_STUORA_OPERATOR_REPRESENTATIVE: 'Fixture representative',
    EXPO_PUBLIC_STUORA_PRIVACY_CONTACT: 'privacy@fixture.invalid',
    EXPO_PUBLIC_STUORA_SUPERVISORY_AUTHORITY: 'Fixture authority',
    EXPO_PUBLIC_STUORA_LEGAL_REVIEWED: 'confirmed',
    EXPO_PUBLIC_STUORA_WEB_HOST: 'Fixture hosting provider',
    EXPO_PUBLIC_STUORA_EMAIL_PROVIDER: 'Fixture mail provider',
  };
  const run = (env) => {
    const result = spawnSync(process.execPath, ['--experimental-strip-types', script], { cwd, env, encoding: 'utf8', timeout: 15000 });
    assert.ifError(result.error);
    assert.ok(!result.stderr.includes(base.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY), 'never print key');
    return result;
  };
  let r = run(base);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /production requires completed legal pages/);
  r = run({ ...base, ...reviewedTestOnly, EXPO_PUBLIC_STUORA_LEGAL_REVIEWED: '' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /LEGAL_REVIEWED/);
  r = run({ ...base, ...reviewedTestOnly });
  assert.equal(r.status, 0, r.stderr);
  r = run({ ...base, EAS_BUILD_PROFILE: 'testflight', ...eas.build['play-internal'].env });
  assert.equal(r.status, 0, r.stderr);
  r = run({ ...base, ...reviewedTestOnly, EAS_BUILD_PROFILE: 'testflight' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /approved staging/);
  r = run({ ...base, ...reviewedTestOnly, EXPO_PUBLIC_STUORA_LISTING_PHOTOS: 'enabled' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /LISTING_PHOTOS/);
  r = run({ ...base, ...reviewedTestOnly, EAS_BUILD_PROFILE: '' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /unrecognized or missing/);
  r = run({ ...base, EAS_BUILD_PROFILE: 'testflight', ...eas.build['play-internal'].env, EXPO_PUBLIC_SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /approved staging/);
});
