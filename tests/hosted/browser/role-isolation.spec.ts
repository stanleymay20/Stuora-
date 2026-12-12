import { test, expect, type BrowserContext } from '@playwright/test';
import { rolePreview, roleRequestAllowed, distinctStagingRoles, type RoleProof } from '../previewIdentity';

const backend='https://uptjcspizukpjcoayhtn.supabase.co';
const preview=rolePreview();
const enabled=process.env.GISMATE_ROLE_CHECK === 'I_APPROVE_STAGING_SIGNINS';
if (enabled && !preview) throw Error('Require matching immutable preview and checkout, with staging writes disabled.');

async function proof(context: BrowserContext, role: string, origin: string): Promise<RoleProof> {
  const email=process.env['STUORA_TEST_'+role+'_EMAIL'];
  const password=process.env['STUORA_TEST_'+role+'_PASSWORD'];
  if (!email || !password) throw Error('Controlled role credentials missing');
  let denied=false;
  await context.route('**/*', async route=>{
    const req=route.request();
    if (roleRequestAllowed(req.url(), req.method(), origin, role === 'MODERATOR')) {
      await route.continue();
    } else {
      denied=true;
      await route.abort('blockedbyclient');
    }
  });
  const page=await context.newPage();
  await page.goto(origin+'/?stuora=profile');
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.getByLabel('Password',{exact:true}).fill(password);
  const observe=(path:string)=>page.waitForResponse(r=>r.request().method()==='POST' &&
    r.url().split('?')[0]===backend+path && r.ok()).then(r=>r.json());
  const queues = role === 'MODERATOR' ? Promise.all(['moderation_queue','list_pending_student_activities']
    .map(name => page.waitForResponse(r => r.url().split('?')[0] === backend+'/rest/v1/rpc/'+name &&
      r.request().method()==='POST' && r.ok()))) : Promise.resolve([]);
  const [auth,moderator,admin,status]=await Promise.all([
    observe('/auth/v1/token'),observe('/rest/v1/rpc/am_i_moderator'),
    observe('/rest/v1/rpc/am_i_platform_admin'),observe('/rest/v1/rpc/my_student_verification'),
    queues, page.getByRole('button',{name:'Sign in',exact:true}).click()
  ]);
  await expect(page.getByText('Your GISMATE Passport',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Save profile',exact:true})).toBeVisible();
  await expect(page.getByText('Moderation queue',{exact:true})).toHaveCount(role==='MODERATOR'?1:0);
  if (denied) throw Error('Unexpected request during isolated sign-in');
  return {id:auth?.user?.id,verified:status?.verified_student,moderator,admin};
}

test('live staging roles in three independent sessions without content writes',async ({browser})=>{
  test.skip(!enabled,'Requires separately authorised staging sign-ins');
  const contexts: BrowserContext[]=[];
  try {
    const proofs: RoleProof[]=[];
    for (const role of ['STUDENT_A','STUDENT_B','MODERATOR']) {
      const context=await browser.newContext({serviceWorkers:'block'});
      contexts.push(context);
      proofs.push(await proof(context,role,preview!));
    }
    expect(distinctStagingRoles(proofs)).toBe(true);
  } catch {
    // Playwright errors can include inputs and user-facing account content.
    throw new Error('Role check failed. Verify controlled accounts, preview provenance and staging access.');
  } finally {
    await Promise.all(contexts.map(c=>c.close()));
  }
});
