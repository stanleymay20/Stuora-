import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { aiAssistantPreviewEnabled, branchAlias, deriveCloudflareOrigins, employerPreviewEnabled, EMPLOYER_QA_BRANCH, PRODUCTION_URL, STAGING_URL } from '../scripts/build-cloudflare-web.mjs';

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

const qa = { CF_PAGES: '1', CF_PAGES_BRANCH: 'qa/employer-e04', GISMATE_PAGES_PROJECT: 'gismate-staging',
  CF_PAGES_URL: 'https://1a2b3c4d.gismate-staging.pages.dev', EXPO_PUBLIC_STUORA_ENV: 'staging', EXPO_PUBLIC_SUPABASE_URL: STAGING_URL };

test('employer UI: enabled only for the approved QA branch, project, environment and backend', () => {
  assert.equal(EMPLOYER_QA_BRANCH, 'qa/employer-e04');
  assert.equal(employerPreviewEnabled(qa), true);
  assert.deepEqual(deriveCloudflareOrigins(qa), { origin: qa.CF_PAGES_URL, alias: 'https://qa-employer-e04.gismate-staging.pages.dev' });
});

test('employer UI: other branches, including the staging release and production branches, are disabled', () => {
  for (const branch of ['release/gismate-ga', 'main', 'production', 'qa/employer-e04-x', 'QA/employer-e04', 'qa/employer', ''])
    assert.equal(employerPreviewEnabled({ ...qa, CF_PAGES_BRANCH: branch }), false, branch);
  const prod = { ...qa, CF_PAGES_BRANCH: 'production', EXPO_PUBLIC_STUORA_ENV: 'production', EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL };
  assert.equal(employerPreviewEnabled(prod), false);
});

test('employer UI: wrong project, environment or backend, or outside Cloudflare, are disabled', () => {
  for (const project of [undefined, 'gismate', 'gismate-staging-2', 'Gismate-Staging'])
    assert.equal(employerPreviewEnabled({ ...qa, GISMATE_PAGES_PROJECT: project }), false, String(project));
  for (const envName of ['production', 'test', 'development', undefined])
    assert.equal(employerPreviewEnabled({ ...qa, EXPO_PUBLIC_STUORA_ENV: envName }), false, String(envName));
  for (const url of [PRODUCTION_URL, STAGING_URL + '/', 'https://uptjcspizukpjcoayhtn.supabase.co.evil.example', 'https://stuora-test.invalid', undefined])
    assert.equal(employerPreviewEnabled({ ...qa, EXPO_PUBLIC_SUPABASE_URL: url }), false, String(url));
  for (const cf of [undefined, '0', 'true'])
    assert.equal(employerPreviewEnabled({ ...qa, CF_PAGES: cf }), false, String(cf));
});

// Runs the real build entry point with the export step stubbed out, and reports the
// employer flag that the export would have received.
function effectiveFlag(env) {
  const res = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { readFileSync } from 'node:fs';
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    childProcess.spawnSync = (cmd, args, opts) => { process.stdout.write('FLAG=' + (opts.env.EXPO_PUBLIC_GISMATE_EMPLOYERS ?? '<unset>') + '\\n' + 'AI=' + (opts.env.EXPO_PUBLIC_STUORA_AI_ASSISTANT ?? '<unset>') + '\\n'); return { status: 0 }; };
    syncBuiltinESMExports();
    process.argv[1] = new URL('./scripts/build-cloudflare-web.mjs', 'file://' + process.cwd() + '/').pathname;
    await import(new URL('./scripts/build-cloudflare-web.mjs', 'file://' + process.cwd() + '/').href);
  `], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const m = /FLAG=(.*)/.exec(res.stdout), ai = /AI=(.*)/.exec(res.stdout);
  return { flag: m ? m[1] : null, ai: ai ? ai[1] : null, out: res.stdout + res.stderr };
}

test('employer UI: an inherited EXPO_PUBLIC_GISMATE_EMPLOYERS=enabled is stripped outside the QA preview', () => {
  const inherited = { EXPO_PUBLIC_GISMATE_EMPLOYERS: 'enabled' };
  assert.equal(effectiveFlag({ ...qa, ...inherited }).flag, 'enabled');
  const other = effectiveFlag({ ...qa, ...inherited, CF_PAGES_BRANCH: 'release/gismate-ga', CF_PAGES_URL: 'https://1a2b3c4d.gismate-staging.pages.dev' });
  assert.equal(other.flag, '<unset>', other.out);
  assert.match(other.out, /employer review UI: disabled/);
  const wrongProject = effectiveFlag({ ...qa, ...inherited, GISMATE_PAGES_PROJECT: 'gismate', CF_PAGES_URL: 'https://1a2b3c4d.gismate.pages.dev' });
  assert.equal(wrongProject.flag, '<unset>', wrongProject.out);
  const prod = effectiveFlag({ ...inherited, CF_PAGES: '1', CF_PAGES_BRANCH: 'production', CF_PAGES_URL: 'https://1a2b3c4d.gismate.pages.dev',
    EXPO_PUBLIC_STUORA_ENV: 'production', EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL, EXPO_PUBLIC_STUORA_WEB_ORIGIN: 'https://gismate.com' });
  assert.equal(prod.flag, '<unset>', prod.out);
});

test('AI assistant UI: switched on only for the QA preview; inherited values are stripped everywhere else', () => {
  assert.equal(aiAssistantPreviewEnabled(qa), true);
  const onQa = effectiveFlag(qa);
  assert.equal(onQa.ai, 'enabled', onQa.out);
  assert.match(onQa.out, /AI assistant UI: ENABLED \(QA preview qa\/employer-e04\)/);
  const main = { ...qa, CF_PAGES_BRANCH: 'release/gismate-ga', CF_PAGES_URL: 'https://1a2b3c4d.gismate-staging.pages.dev' };
  assert.equal(aiAssistantPreviewEnabled(main), false);
  assert.equal(effectiveFlag(main).ai, '<unset>', 'not switched on elsewhere');
  // An inherited dashboard/shell value cannot activate it outside the QA preview.
  const inherited = { EXPO_PUBLIC_STUORA_AI_ASSISTANT: 'enabled' };
  const inheritedMain = effectiveFlag({ ...main, ...inherited });
  assert.equal(inheritedMain.ai, '<unset>', inheritedMain.out);
  assert.match(inheritedMain.out, /AI assistant UI: disabled/);
  assert.equal(effectiveFlag({ ...qa, ...inherited, GISMATE_PAGES_PROJECT: 'gismate', CF_PAGES_URL: 'https://1a2b3c4d.gismate.pages.dev' }).ai, '<unset>');
  // A preview pointed at the production backend is refused before any export at all.
  const prodBackend = effectiveFlag({ ...qa, ...inherited, EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL });
  assert.equal(prodBackend.ai, null, prodBackend.out);
  assert.match(prodBackend.out, /build refused/);
  assert.equal(effectiveFlag({ ...qa, ...inherited }).ai, 'enabled', 'the approved QA preview is unaffected');
  const prod = { CF_PAGES: '1', CF_PAGES_BRANCH: 'production', CF_PAGES_URL: 'https://1a2b3c4d.gismate.pages.dev',
    EXPO_PUBLIC_STUORA_ENV: 'production', EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL, EXPO_PUBLIC_STUORA_WEB_ORIGIN: 'https://gismate.com' };
  assert.equal(aiAssistantPreviewEnabled(prod), false);
  assert.equal(effectiveFlag(prod).ai, '<unset>');
  assert.equal(effectiveFlag({ ...prod, ...inherited }).ai, '<unset>', 'production cannot inherit it');
  for (const env of [{ ...qa, GISMATE_PAGES_PROJECT: 'gismate' }, { ...qa, EXPO_PUBLIC_STUORA_ENV: 'production' },
    { ...qa, EXPO_PUBLIC_SUPABASE_URL: PRODUCTION_URL }, { ...qa, CF_PAGES: undefined }])
    assert.equal(aiAssistantPreviewEnabled(env), false);
});
