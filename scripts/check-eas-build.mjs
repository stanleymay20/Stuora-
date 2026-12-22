// Required by the standard EAS npm lifecycle hook after dependencies install.
// Read only the EAS build process environment: a developer's local .env must
// never silently qualify a store build. EAS build-profile env and the selected
// EAS environment provide these values. No network request or secret logging.
// Use the exact same pure validators as the web preflight and application.
import { validateBackendConfig } from '../src/backend/config.ts';
import { assertLegalReady } from '../src/legal/operator.ts';
import { assertEasBuildProfile } from './eas-build-profile.mjs';

try {
  const config = validateBackendConfig({
    mode: process.env.EXPO_PUBLIC_STUORA_ENV,
    url: process.env.EXPO_PUBLIC_SUPABASE_URL,
    key: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    webOrigin: process.env.EXPO_PUBLIC_STUORA_WEB_ORIGIN,
    webOriginAlias: process.env.EXPO_PUBLIC_STUORA_WEB_ORIGIN_ALIAS,
  });
  assertEasBuildProfile(process.env.EAS_BUILD_PROFILE, config, process.env);
  assertLegalReady(config.mode, process.env);
  console.log(`GISMATE EAS ${config.mode} configuration validated.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
