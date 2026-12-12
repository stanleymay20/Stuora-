import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = JSON.parse(readFileSync('app.json', 'utf8')).expo;
const eas = JSON.parse(readFileSync('eas.json', 'utf8'));
const workflow = readFileSync('.eas/workflows/ios-testflight.yml', 'utf8');

test('TestFlight candidate is GISMATE on the existing Stuora iOS app identity, version 0.1.7', () => {
  assert.equal(app.name, 'GISMATE');
  assert.equal(app.owner, 'stuora');
  assert.equal(app.slug, 'stuora');
  assert.equal(app.version, '0.1.7');
  assert.equal(app.ios.bundleIdentifier, 'com.stuora.app');
  assert.equal(app.ios.buildNumber, '2');
  assert.equal(app.extra?.eas?.projectId, '1ab07441-9b46-45a3-a5f6-2e33ea5bcf30');
});

test('signed TestFlight profile targets staging and the existing App Store Connect record', () => {
  const staging = eas.build['play-internal'];
  const ios = eas.build.testflight;
  assert.equal(ios.extends, 'play-internal');
  assert.equal(ios.ios.credentialsSource, 'remote');
  assert.equal(staging.distribution, 'store');
  assert.equal(staging.environment, 'preview');
  assert.equal(staging.env.EXPO_PUBLIC_STUORA_ENV, 'staging');
  assert.equal(staging.env.EXPO_PUBLIC_SUPABASE_URL, 'https://uptjcspizukpjcoayhtn.supabase.co');
  // Staging device builds exercise every released feature: feeds, city check, assistant.
  for (const flag of ['EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS', 'EXPO_PUBLIC_STUORA_CITY_LOOKUP', 'EXPO_PUBLIC_STUORA_AI_ASSISTANT'])
    assert.equal(staging.env[flag], 'enabled', flag);
  // Group files stay off until the scanner is deployed and approved.
  assert.equal(Object.hasOwn(staging.env, 'EXPO_PUBLIC_STUORA_GROUP_FILES'), false);
  assert.equal(eas.submit.testflight.ios.ascAppId, '6838005817');
  // Expo's publishable staging key is read from Expo environment; never commit
  // an Apple credential, EXPO_TOKEN, or a service-role key into this profile.
  assert.equal(Object.hasOwn(staging.env, 'EXPO_TOKEN'), false);
  assert.equal(Object.hasOwn(staging.env, 'SUPABASE_SERVICE_ROLE_KEY'), false);
});

test('TestFlight workflow is manual-only and never submits for external beta review', () => {
  assert.match(workflow, /^on:\s*\r?\n\s+workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^\s*(?:push|schedule|pull_request):/m);
  assert.match(workflow, /type:\s*build/);
  assert.match(workflow, /type:\s*testflight/);
  assert.equal((workflow.match(/profile:\s*testflight/g) ?? []).length, 2);
  assert.match(workflow, /build_id:\s*\$\{\{ needs\.build_ios\.outputs\.build_id \}\}/);
  assert.match(workflow, /submit_beta_review:\s*false/);
  // Expo defaults the testflight job to the production environment unless set.
  const submitJob = workflow.slice(workflow.indexOf('submit_ios:'));
  assert.match(submitJob, /^\s+environment:\s*preview\s*$/m);
  assert.doesNotMatch(workflow, /environment:\s*production/);
  assert.doesNotMatch(workflow, /^\s*(?:external_groups|internal_groups):/m);
});

test('device-test workflow: manual, staging, internal Android APK and internal TestFlight only', () => {
  const wf = readFileSync('.eas/workflows/device-test.yml', 'utf8');
  const android = eas.build['device-test-android'];
  assert.equal(android.extends, 'play-internal', 'inherits the staging backend');
  assert.equal(android.distribution, 'internal');
  assert.equal(android.android.buildType, 'apk');
  assert.equal(android.android.credentialsSource, 'remote');
  assert.equal(Object.hasOwn(android.env ?? {}, 'EXPO_PUBLIC_SUPABASE_URL'), false, 'no backend override');
  assert.match(wf, /^on:\s*\r?\n\s+workflow_dispatch:/m);
  assert.doesNotMatch(wf, /^\s*(?:push|schedule|pull_request):/m);
  assert.match(wf, /profile:\s*device-test-android/);
  assert.equal((wf.match(/run:\s*npm run check:environment/g) ?? []).length, 2);
  assert.match(wf, /build_id:\s*\$\{\{ needs\.build_ios\.outputs\.build_id \}\}/);
  assert.match(wf, /submit_beta_review:\s*false/);
  assert.match(wf.slice(wf.indexOf('submit_ios:')), /^\s+environment:\s*preview\s*$/m);
  assert.doesNotMatch(wf, /environment:\s*production|type:\s*submit\b/);
  assert.doesNotMatch(wf, /^\s*(?:external_groups|internal_groups):/m);
});

test('simulator uses the current Expo target and retains the installed application identity', () => {
  const simulator = readFileSync('.github/workflows/ios-simulator.yml', 'utf8');
  assert.ok(simulator.includes(`-workspace ios/${app.name}.xcworkspace -scheme ${app.name} `));
  assert.ok(simulator.includes(`Release-iphonesimulator/${app.name}.app"`));
  assert.ok(simulator.includes(`simctl launch "$device" ${app.ios.bundleIdentifier}`));
  assert.ok(simulator.includes(`'${app.scheme}://auth-callback'`));
  assert.match(simulator, /CODE_SIGNING_ALLOWED=NO/);
});

test('both manual staging uploads identify the actual release in TestFlight', () => {
  for (const source of [workflow,readFileSync('.eas/workflows/device-test.yml','utf8')]) {
    const note = source.split('changelog: "')[1] ?? '';
    assert.ok(note.startsWith(app.name+' '+app.version+' '));
  }
});
