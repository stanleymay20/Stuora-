// EAS's built-in EAS_BUILD_PROFILE is set for standard signed/native builds.
// This is an extra build-time boundary, not a substitute for RLS or release approval.
// Keep it separate from the general web/development check so local Expo use is unaffected.
const stagingProfiles = new Set(['play-internal', 'testflight', 'ios-simulator', 'device-test-android']);
const stagingUrl = 'https://uptjcspizukpjcoayhtn.supabase.co';
const productionUrl = 'https://mljmifovcthvtuquvyzf.supabase.co';
const blockedFlags = [
  'EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS',
  'EXPO_PUBLIC_STUORA_CITY_LOOKUP',
  'EXPO_PUBLIC_STUORA_AI_ASSISTANT',
  'EXPO_PUBLIC_STUORA_LISTING_PHOTOS',
];

export function assertEasBuildProfile(profile, { mode, url }, env) {
  const fail = message => { throw new Error('GISMATE EAS configuration: ' + message); };
  if (profile === 'store-production') {
    if (mode !== 'production' || url !== productionUrl)
      fail('store-production requires the approved production backend and mode.');
    for (const flag of blockedFlags)
      if (env[flag] !== 'disabled')
        fail(flag + ' must be explicitly disabled until its production release gate is approved.');
    return;
  }
  if (!stagingProfiles.has(profile)) fail('unrecognized or missing EAS build profile.');
  if (mode !== 'staging' || url !== stagingUrl)
    fail('staging device builds require the approved staging backend and mode.');
}
