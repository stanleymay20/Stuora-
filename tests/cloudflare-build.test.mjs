import { test } from 'node:test';
import assert from 'node:assert/strict';
import { branchAlias, deriveCloudflareOrigins, PRODUCTION_URL, STAGING_URL } from '../scripts/build-cloudflare-web.mjs';

const preview = {
  CF_PAGES: '1', CF_PAGES_URL: 'https://1a2b3c4d.gismate.pages.dev', CF_PAGES_BRANCH: 'release/gismate-ga',
  EXPO_PUBLIC_STUORA_ENV: 'staging', EXPO_PUBLIC_SUPABASE_URL: STAGING_URL,
};

test('outside Cloudflare nothing is derived', () => {
  assert.equal(deriveCloudflareOrigins({}), null);
});

test('previews use the staging backend and the immutable deployment URL plus the branch alias', () => {
  assert.deepEqual(deriveCloudflareOrigins(preview), {
    origin: 'https://1a2b3c4d.gismate.pages.dev', alias: 'https://release-gismate-ga.gismate.pages.dev' });
  assert.throws(() => deriveCloudflareOrigins({ ...preview, EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL }), /staging backend/);
  assert.throws(() => deriveCloudflareOrigins({ ...preview, EXPO_PUBLIC_STUORA_ENV: 'production' }), /staging backend/);
  assert.throws(() => deriveCloudflareOrigins({ ...preview, CF_PAGES_URL: 'https://evil.example' }), /unrecognized/);
  assert.throws(() => deriveCloudflareOrigins({ ...preview, CF_PAGES_URL: 'https://1a2b3c4d.other.pages.dev' }), /unrecognized/);
});

test('production needs the production backend and an approved GISMATE domain', () => {
  const prod = { CF_PAGES: '1', CF_PAGES_BRANCH: 'production', CF_PAGES_URL: 'https://1a2b3c4d.gismate.pages.dev',
    EXPO_PUBLIC_STUORA_ENV: 'production', EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL };
  assert.throws(() => deriveCloudflareOrigins(prod), /approved GISMATE domain/);
  assert.deepEqual(deriveCloudflareOrigins({ ...prod, EXPO_PUBLIC_STUORA_WEB_ORIGIN: 'https://gismate.com' }),
    { origin: 'https://gismate.com', alias: null });
  assert.throws(() => deriveCloudflareOrigins({ ...prod, EXPO_PUBLIC_STUORA_WEB_ORIGIN: 'https://gismate.pages.dev' }));
  assert.throws(() => deriveCloudflareOrigins({ ...prod, EXPO_PUBLIC_SUPABASE_URL: STAGING_URL, EXPO_PUBLIC_STUORA_WEB_ORIGIN: 'https://gismate.com' }), /production backend/);
});

test('branch aliases are lower case, hyphenated and at most 28 characters', () => {
  assert.equal(branchAlias('Feature/My_Branch!!'), 'feature-my-branch');
  assert.equal(branchAlias('a'.repeat(40)).length, 28);
  assert.equal(branchAlias('///'), null);
});

test('only the staging release branch receives the stable staging hostname', () => {
  const env = { ...preview, GISMATE_PAGES_PROJECT: 'gismate-staging',
    CF_PAGES_URL: 'https://1a2b3c4d.gismate-staging.pages.dev' };
  assert.deepEqual(deriveCloudflareOrigins(env),
    { origin: env.CF_PAGES_URL, alias: 'https://gismate-staging.pages.dev' });
  assert.equal(deriveCloudflareOrigins({ ...env, CF_PAGES_BRANCH: 'feature/example' }).alias,
    'https://feature-example.gismate-staging.pages.dev');
  assert.throws(() => deriveCloudflareOrigins({ ...env, EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL }));
});
