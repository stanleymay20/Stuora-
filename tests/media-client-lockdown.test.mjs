import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
function list(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(f=>f.isDirectory()?list(join(dir,f.name)):/\.[tj]sx?$/.test(f.name)?[join(dir,f.name)]:[]);}
test('Client never uploads media directly to Storage; listing photos go only through the trusted Edge Function',()=>{
 for(const path of list('src')) {
  const code=readFileSync(path,'utf8');
  assert.doesNotMatch(code,/\.storage\.from\(['"][^'"]+['"]\)\.upload\s*\(/,'Direct storage upload in '+path);
 }
 const upload=readFileSync('src/listings/listingPhotoUpload.ts','utf8');
 assert.match(upload,/\/functions\/v1\/listing-photo-intake/);
 assert.match(upload,/PREPARED_MAX_SIDE = 1600/);
 assert.match(upload,/SaveFormat\.JPEG/);
 assert.doesNotMatch(upload,/exif:\s*true/);
 const listing=readFileSync('src/listings/ListingWorkspace.tsx','utf8');
 assert.match(listing,/features\.listingPhotos/,'photo uploads stay behind an explicit build flag');
});
test('Server write gate: staging only, exact activation, approved origin; client limits fit the server',()=>{
 const gate=readFileSync('supabase/functions/listing-photo-intake/releaseGate.ts','utf8');
 assert.match(gate,/activation === "STAGING_APPROVED"/);
 assert.match(gate,/apiUrl === STAGING_API_URL/);
 assert.match(readFileSync('supabase/functions/listing-photo-intake/core.ts','utf8'),/MAX_INPUT_BYTES = 2 \* 1024 \* 1024/);
 assert.match(readFileSync('src/listings/listingPhotoUpload.ts','utf8'),/PREPARED_MAX_BYTES = 2 \* 1024 \* 1024/);
 const eas=JSON.parse(readFileSync('eas.json','utf8'));
 assert.equal(eas.build['store-production'].env.EXPO_PUBLIC_STUORA_LISTING_PHOTOS,'disabled','production photo uploads must be explicitly disabled without a reviewed release change');
 assert.match(readFileSync('.github/workflows/ci.yml','utf8'),/media-client-lockdown\.test\.mjs/);
});
