// The store-production EAS profile is the only path to a public GISMATE build.
// It must target the production backend only, keep unqualified features off,
// and never be wired to an automatic submit. Enabling a feature here is an
// explicit, reviewed change to this test.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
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
