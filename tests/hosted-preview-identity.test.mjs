import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
const source=readFileSync('tests/hosted/previewIdentity.ts','utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
assert.equal(compiled.diagnostics?.length??0,0);
const module={exports:{}};
runInNewContext(compiled.outputText,{
  module,exports:module.exports,URL,
  require:(name)=>{if(name==='node:child_process')return {execFileSync:()=> 'a'.repeat(40)};throw Error('Unexpected module '+name);}
});
const {validateApprovedPreview,approvedPreviewFromEnvironment}=module.exports;
const sha='a'.repeat(40),url='https://stuora-preview-frco0jbaw-stanleymay20s-projects.vercel.app';
const valid={previewUrl:url,deploymentSha:sha,checkedOutSha:sha};
test('only immutable GISMATE Preview origin and exact matching checked-out commit qualify',()=>{
 assert.equal(validateApprovedPreview(valid),url);
 assert.equal(validateApprovedPreview({...valid,deploymentSha:'b'.repeat(40)}),null);
 assert.equal(validateApprovedPreview({...valid,deploymentSha:sha.slice(0,39)}),null);
 assert.equal(validateApprovedPreview({...valid,previewUrl:'http://'+url.slice(8)}),null);
 for(const bad of [
  'https://stuora-preview-frco0jbaw-stanleymay20s-projects.vercel.app/',
  'https://stuora-preview-frco0jbaw-stanleymay20s-projects.vercel.app/?s=1',
  'https://stuora-preview-frco0jbaw-stanleymay20s-projects.vercel.app.evil.com',
  'https://stuora-preview-git-old-stanleymay20s-projects.vercel.app',
  'https://stuora-preview-frco0jbaw-stanleymay20s-projects.vercel.app:443',
  'https://example.com','https://mljmifovcthvtuquvyzf.supabase.co',
  'https://user:pass@stuora-preview-frco0jbaw-stanleymay20s-projects.vercel.app'
 ])assert.equal(validateApprovedPreview({...valid,previewUrl:bad}),null,bad);
});
test('approval flag gates the hosted preview before any credentials or navigation',()=>{
 assert.equal(approvedPreviewFromEnvironment({}),null);
 assert.equal(approvedPreviewFromEnvironment({STUORA_STAGING_PREVIEW_URL:url,STUORA_VERIFIED_DEPLOYMENT_SHA:sha}),null);
 assert.equal(approvedPreviewFromEnvironment({STUORA_STAGING_ACCEPTANCE:'I_APPROVE_STAGING_TEST_WRITES',STUORA_STAGING_PREVIEW_URL:url,STUORA_VERIFIED_DEPLOYMENT_SHA:sha}),url);
 assert.equal(approvedPreviewFromEnvironment({STUORA_STAGING_ACCEPTANCE:'I_APPROVE_STAGING_TEST_WRITES',STUORA_STAGING_PREVIEW_URL:url,STUORA_VERIFIED_DEPLOYMENT_SHA:'b'.repeat(40)}),null);
});
test('two-student suite never targets an old pinned deployment or current public Storage upload',()=>{
 const spec=readFileSync('tests/hosted/browser/real-two-student.spec.ts','utf8');
 const config=readFileSync('playwright.hosted.config.ts','utf8');
 assert.match(spec,/approvedPreviewFromEnvironment\(\)/);
 assert.match(config,/approvedPreviewFromEnvironment\(\)/);
 assert.doesNotMatch(spec,/fileChooser|setFiles\(|assertStagingPhotoLoads|photoAttached|\/storage\/v1\/object\/public/);
 assert.doesNotMatch(spec,/git-fix-ga-recover/);
 assert.doesNotMatch(config,/git-fix-ga-recover/);
 assert.match(spec,/test\.skip\(!ready/);
});

test('Pages staging requires a deployment host, verified SHA and explicit approval',()=>{
 const previewUrl='https://89ab12ef.gismate-staging.pages.dev';
 const env={STUORA_STAGING_PREVIEW_URL:previewUrl,STUORA_VERIFIED_DEPLOYMENT_SHA:sha};
 assert.equal(approvedPreviewFromEnvironment(env),null);
 assert.equal(approvedPreviewFromEnvironment({...env,STUORA_STAGING_ACCEPTANCE:'I_APPROVE_STAGING_TEST_WRITES'}),previewUrl);
 assert.equal(validateApprovedPreview({...valid,previewUrl,checkedOutSha:'b'.repeat(40)}),null);
 for(const bad of ['https://gismate-staging.pages.dev','https://main.gismate-staging.pages.dev',
 'https://89ab12ef.gismate.pages.dev',previewUrl+'.example.org',previewUrl+'/login',previewUrl+'?x=1',
 previewUrl.replace('https:', 'http:'),previewUrl.replace('89ab12ef','89ab12eg')])
  assert.equal(validateApprovedPreview({...valid,previewUrl:bad}),null,bad);
});

test('role check requires an approved immutable staging build and excludes write mode',()=>{
  const {rolePreview}=module.exports;
  const env={STUORA_STAGING_PREVIEW_URL:url,STUORA_VERIFIED_DEPLOYMENT_SHA:sha};
  assert.equal(rolePreview(env),null);
  env.GISMATE_ROLE_CHECK='I_APPROVE_STAGING_SIGNINS';
  assert.equal(rolePreview(env),url);
  assert.equal(rolePreview({...env,STUORA_VERIFIED_DEPLOYMENT_SHA:'b'.repeat(40)}),null);
  assert.equal(rolePreview({...env,STUORA_STAGING_ACCEPTANCE:'I_APPROVE_STAGING_TEST_WRITES'}),null);
});
test('role proof requires unique identities, two verified students and a separate non-admin moderator',()=>{
  const {distinctStagingRoles:check}=module.exports;
  const [a,b,m]=[1,2,3].map(n=>({id:'10000000-0000-4000-8000-00000000000'+n,verified:n!==3,moderator:n===3,admin:false}));
  assert.equal(check([a,b,m]),true);
  for(const set of [[a,b],[a,a,m],[a,b,{...m,id:b.id}],[a,b,{...m,admin:true}],
    [a,{...b,verified:false},m],[a,{...b,moderator:true},m],[a,b,{...m,moderator:false}],
    [{...a,admin:null},b,m],[a,{...b,id:''},m]]) assert.equal(check(set),false);
});

test('role preflight limits traffic to staging and permits queue reads only for moderator',()=>{
  const base='https://uptjcspizukpjcoayhtn.supabase.co';
  const allow=(path,method='POST',mod=false)=>module.exports.roleRequestAllowed(base+path,method,url,mod);
  assert.equal(allow('/auth/v1/token?grant_type=password'),true);
  assert.equal(allow('/auth/v1/signup'),false);
  assert.equal(allow('/rest/v1/rpc/my_student_verification'),true);
  for(const name of ['moderation_queue','list_pending_student_activities']){
    assert.equal(allow('/rest/v1/rpc/'+name),false);
    assert.equal(allow('/rest/v1/rpc/'+name,'GET'),false);
    assert.equal(allow('/rest/v1/rpc/'+name,'POST',true),true);
  }
  for(const method of ['POST','PATCH','DELETE']){
    assert.equal(allow('/rest/v1/listings',method,true),false);
    assert.equal(allow('/rest/v1/rpc/moderate_report',method,true),false);
  }
  assert.equal(module.exports.roleRequestAllowed('https://other.supabase.co/rest/v1/profiles','GET',url,true),false);
  assert.equal(module.exports.roleRequestAllowed(url+'/','GET',url,false),true);
});
