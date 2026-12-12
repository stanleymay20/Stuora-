import { execFileSync } from 'node:child_process';

/** Only deployment-specific hosts of the dedicated staging projects qualify.
 * A human/operator must independently read the matching deployed Git SHA
 * from the provider deployment record before supplying it. This checks
 * provenance consistency but DOES NOT itself query a hosting API.
 */
export function validateApprovedPreview(input: {
  previewUrl?: string;
  deploymentSha?: string;
  checkedOutSha?: string;
}): string | null {
  const { previewUrl, deploymentSha, checkedOutSha } = input;
  if (!previewUrl || !deploymentSha || !checkedOutSha) return null;
  try {
    const u = new URL(previewUrl);
    // A matching host alone does not establish provenance. Independently
    // verify the deployment ID and SHA together before setting the approval.
    const pages = /^[a-f0-9]{8}\.gismate-staging\.pages\.dev$/.test(u.hostname);
    if (u.protocol !== 'https:' || previewUrl !== u.origin || u.port ||
      u.username || u.password || u.pathname !== '/' || u.search || u.hash ||
      (!pages && !/^stuora-preview-[a-z0-9]+-stanleymay20s-projects\.vercel\.app$/.test(u.hostname))) return null;
    if (!/^[a-f0-9]{40}$/.test(deploymentSha) ||
      !/^[a-f0-9]{40}$/.test(checkedOutSha) ||
      deploymentSha !== checkedOutSha) return null;
    return u.origin;
  } catch { return null; }
}

export function approvedPreviewFromEnvironment(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.STUORA_STAGING_ACCEPTANCE !== 'I_APPROVE_STAGING_TEST_WRITES') return null;
  const head = execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8', stdio:['ignore','pipe','ignore']}).trim();
  return validateApprovedPreview({
    previewUrl: env.STUORA_STAGING_PREVIEW_URL,
    deploymentSha: env.STUORA_VERIFIED_DEPLOYMENT_SHA,
    checkedOutSha: head,
  });
}

export function rolePreview(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.GISMATE_ROLE_CHECK !== 'I_APPROVE_STAGING_SIGNINS' || env.STUORA_STAGING_ACCEPTANCE) return null;
  return validateApprovedPreview({
    previewUrl: env.STUORA_STAGING_PREVIEW_URL,
    deploymentSha: env.STUORA_VERIFIED_DEPLOYMENT_SHA,
    checkedOutSha: execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim(),
  });
}

export type RoleProof = {id: unknown; verified: unknown; moderator: unknown; admin: unknown};

export function distinctStagingRoles(proofs: RoleProof[]): boolean {
  return proofs.length === 3 && new Set(proofs.map(p => p.id)).size === 3 &&
    proofs.every((p,i) => typeof p.id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(p.id)
      && p.admin === false && p.moderator === (i === 2)
      && typeof p.verified === 'boolean' && (i === 2 || p.verified));
}

export function roleRequestAllowed(raw: string, method: string, preview: string, moderator: boolean): boolean {
  const u = new URL(raw);
  if (u.username || u.password) return false;
  const read = method === 'GET' || method === 'HEAD';
  if (u.origin === preview) return read;
  if (u.origin !== 'https://uptjcspizukpjcoayhtn.supabase.co') return false;
  if (method === 'OPTIONS') return true;
  if (read) return !u.pathname.startsWith('/rest/v1/rpc/');
  if (method !== 'POST') return false;
  if (u.pathname === '/auth/v1/token') return u.search === '?grant_type=password';
  const base = '/rest/v1/rpc/';
  if (!u.pathname.startsWith(base)) return false;
  const rpc = u.pathname.slice(base.length);
  return ['am_i_moderator','am_i_platform_admin','my_student_verification'].includes(rpc)
    || (moderator && ['moderation_queue','list_pending_student_activities'].includes(rpc));
}
