// Cloudflare Pages build (free plan; commercial use permitted). Mirrors
// scripts/build-vercel-web.mjs: Expo embeds public configuration at export
// time, so the ONE approved browser origin is derived from Cloudflare's own
// build variables instead of being typed by hand.
//
//  * Preview deployments (any branch except the production branch) must use
//    the dedicated STAGING backend. Their origin is CF_PAGES_URL, the
//    immutable https://<hash>.<project>.pages.dev address, plus the stable
//    branch alias https://<branch>.<project>.pages.dev.
//  * Production deployments must use the production backend and an explicit
//    EXPO_PUBLIC_STUORA_WEB_ORIGIN on an approved GISMATE domain. They are
//    refused until the owner sets that, so nothing reaches production by
//    accident.
// Configure in Pages: build command `node scripts/build-cloudflare-web.mjs`,
// output directory `dist`, project name `gismate` (or set GISMATE_PAGES_PROJECT).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const STAGING_URL = 'https://uptjcspizukpjcoayhtn.supabase.co';
export const PRODUCTION_URL = 'https://mljmifovcthvtuquvyzf.supabase.co';
export const PRODUCTION_ORIGINS = ['https://gismate.com', 'https://www.gismate.com', 'https://gismate.de', 'https://www.gismate.de'];

const project = env => {
  const name = env.GISMATE_PAGES_PROJECT ?? 'gismate';
  if (!/^[a-z0-9-]{1,58}$/.test(name)) throw new Error('Invalid Pages project name.');
  return name;
};

/** Cloudflare branch aliases: lower case, other characters become "-", at most 28 characters. */
export function branchAlias(branch) {
  const alias = String(branch).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28).replace(/-+$/, '');
  return alias || null;
}

export function deriveCloudflareOrigins(env) {
  if (env.CF_PAGES !== '1') return null;
  const name = project(env);
  const production = env.CF_PAGES_BRANCH === (env.GISMATE_PRODUCTION_BRANCH ?? 'production');
  if (production) {
    if (env.EXPO_PUBLIC_STUORA_ENV !== 'production' || env.EXPO_PUBLIC_SUPABASE_URL !== PRODUCTION_URL)
      throw new Error('The production branch requires the production backend.');
    if (!PRODUCTION_ORIGINS.includes(env.EXPO_PUBLIC_STUORA_WEB_ORIGIN ?? ''))
      throw new Error('Production needs EXPO_PUBLIC_STUORA_WEB_ORIGIN set to an approved GISMATE domain.');
    return { origin: env.EXPO_PUBLIC_STUORA_WEB_ORIGIN, alias: null };
  }
  if (env.EXPO_PUBLIC_STUORA_ENV !== 'staging' || env.EXPO_PUBLIC_SUPABASE_URL !== STAGING_URL)
    throw new Error('Preview deployments require the dedicated staging backend.');
  const url = env.CF_PAGES_URL ?? '';
  const host = new RegExp(`^https://[a-f0-9]{8}\\.${name}\\.pages\\.dev$`);
  if (!host.test(url)) throw new Error('Cloudflare supplied an unrecognized deployment URL.');
  // The primary branch of the dedicated staging project serves the project hostname.
  if (name === 'gismate-staging' && env.CF_PAGES_BRANCH === 'release/gismate-ga')
    return { origin: url, alias: 'https://gismate-staging.pages.dev' };
  const alias = branchAlias(env.CF_PAGES_BRANCH ?? '');
  return { origin: url, alias: alias ? `https://${alias}.${name}.pages.dev` : null };
}

export const EMPLOYER_QA_BRANCH = 'qa/employer-e04';
export const EMPLOYER_QA_PROJECT = 'gismate-staging';

/**
 * The employer review UI is enabled ONLY for the approved QA preview: the
 * qa/employer-e04 branch of the gismate-staging Pages project, built against
 * the staging backend. Every other build gets it explicitly disabled, so a
 * value inherited from the Pages dashboard or the shell can never switch it on.
 * The database still refuses every employer action unless the owner opens a
 * window; this only decides whether the screens are shipped in the bundle.
 */
export function employerPreviewEnabled(env) {
  return env.CF_PAGES === '1'
    && env.CF_PAGES_BRANCH === EMPLOYER_QA_BRANCH
    && (env.GISMATE_PAGES_PROJECT ?? 'gismate') === EMPLOYER_QA_PROJECT
    && env.EXPO_PUBLIC_STUORA_ENV === 'staging'
    && env.EXPO_PUBLIC_SUPABASE_URL === STAGING_URL;
}

/**
 * The AI assistant UI (calls to the stuora-assistant Edge Function) is switched on
 * ONLY for the same approved QA preview as the employer screens. Every other
 * Cloudflare Pages build gets it explicitly removed, so a value inherited from the
 * Pages dashboard or the shell can never activate it outside the approved scope.
 * (Mobile EAS profiles are configured separately in eas.json.) The server remains
 * the gate: STUORA_AI_ASSISTANT, provider keys, JWT, student access and the
 * per-student quota; on any failure the client falls back to keyword search.
 */
export function aiAssistantPreviewEnabled(env) {
  return employerPreviewEnabled(env);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const derived = deriveCloudflareOrigins(process.env);
    const env = { ...process.env };
    if (derived) {
      env.EXPO_PUBLIC_STUORA_WEB_ORIGIN = derived.origin;
      if (derived.alias) env.EXPO_PUBLIC_STUORA_WEB_ORIGIN_ALIAS = derived.alias;
      else delete env.EXPO_PUBLIC_STUORA_WEB_ORIGIN_ALIAS;
      console.log(`GISMATE Cloudflare export for ${derived.origin}${derived.alias ? ' (alias ' + derived.alias + ')' : ''}`);
    }
    if (env.CF_PAGES === '1') {
      if (employerPreviewEnabled(env)) env.EXPO_PUBLIC_GISMATE_EMPLOYERS = 'enabled';
      else delete env.EXPO_PUBLIC_GISMATE_EMPLOYERS;
      console.log(`GISMATE employer review UI: ${env.EXPO_PUBLIC_GISMATE_EMPLOYERS === 'enabled' ? 'ENABLED (QA preview ' + EMPLOYER_QA_BRANCH + ')' : 'disabled'}`);
      if (aiAssistantPreviewEnabled(env)) env.EXPO_PUBLIC_STUORA_AI_ASSISTANT = 'enabled';
      else delete env.EXPO_PUBLIC_STUORA_AI_ASSISTANT;
      console.log(`GISMATE AI assistant UI: ${env.EXPO_PUBLIC_STUORA_AI_ASSISTANT === 'enabled' ? 'ENABLED (QA preview ' + EMPLOYER_QA_BRANCH + ')' : 'disabled'}`);
    }
    const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const result = spawnSync(cmd, ['run', 'export:web'], { stdio: 'inherit', env });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } catch (error) {
    console.error('GISMATE Cloudflare build refused: ' + error.message);
    process.exitCode = 1;
  }
}
