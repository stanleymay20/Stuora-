import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root='supabase/auth-branding/';
const subjects=JSON.parse(readFileSync(root+'subjects.json','utf8')).subjects;
const rows=[["confirmation","link"],["invite","link"],["magic_link","link"],["email_change","link"],["recovery","link"],["reauthentication","otp"],["password_changed_notification","notice"],["email_changed_notification","notice"],["phone_changed_notification","notice"],["identity_linked_notification","notice"],["identity_unlinked_notification","notice"],["mfa_factor_enrolled_notification","notice"],["mfa_factor_unenrolled_notification","notice"]];
test('13 GISMATE email templates use exact safe Go Auth variables',()=>{
 assert.equal(rows.length,13);
 assert.deepEqual(Object.keys(subjects).sort(),rows.map(([key])=>key).sort());
 for(const [key,type] of rows){
  const body=readFileSync(root+key+'.html','utf8');
  assert.match(subjects[key],/^GISMATE \|/);
  // Bilingual: Supabase sends one template whatever the user's language, so German comes first and
  // English follows, each in its own lang section with the same Go template variables.
  assert.match(body,/<html lang="de">/);
  const de=body.match(/<div lang="de">([\s\S]*?)<\/div><hr/)?.[1], en=body.match(/<div lang="en">([\s\S]*?)<\/div><\/td>/)?.[1];
  assert.ok(de&&en,key+': German and English sections');
  const vars=t=>[...new Set(t.match(/{{[^}]*}}/g)||[])].sort();
  if(type!=='otp')assert.deepEqual(vars(de),vars(en),key+': same variables in both languages');
  assert.match(subjects[key],/^GISMATE \| .+ \/ .+$/);
  assert.match(body,/<span lang="de">GISMATE · Kontosicherheit/);
  assert.match(body,/>GISMATE</);
  assert.match(body,/#7048FF/);
  assert.doesNotMatch(body,/supabase|https?:\/\/|<script|<img|javascript:/i);
  if(type==='link'){assert.match(body,/href="{{ \.ConfirmationURL }}"/);assert.doesNotMatch(body,/{{ \.Token }}/);}
  if(type==='otp'){assert.match(body,/{{ \.Token }}/);assert.doesNotMatch(body,/{{ \.ConfirmationURL }}/);}
  if(type==='notice')assert.doesNotMatch(body,/{{ \.ConfirmationURL }}|{{ \.Token }}/);
 }
});
test('authentication UI maps errors rather than showing provider strings',()=>{
 const ui=readFileSync('src/account/AccountPanel.tsx','utf8');
 assert.match(ui,/stuoraAuthError\(result\.error/);
 assert.doesNotMatch(ui,/setIssue\(result\.error\.message\)/);
});

test('canonical vector mark mirrors the three ribbon shapes and gradients from the app',()=>{
 const svg=readFileSync('assets/stuora-mark.svg','utf8');
 const tsx=readFileSync('src/ui/Brand.tsx','utf8');
 const paths=["M57 7V18H21Q18 18 18 21V43Q18 46 21 46H43Q46 46 46 43V33H57V43Q57 57 43 57H21Q7 57 7 43V21Q7 7 21 7Z","M35 26H53Q57 26 57 30V33Q57 37 53 37H35Q30 37 30 31.5Q30 26 35 26Z"];
 for(const d of paths){assert.ok(svg.includes(d));assert.ok(tsx.includes(d));}
 for(const color of ['#7348FF','#19BAEF','#A744F8','#6645FA']){
  assert.ok(svg.includes(color));assert.ok(tsx.includes(color));
 }
 assert.match(svg,/viewBox="0 0 64 64"/);
});

test('Expo uses the approved GISMATE display name and canonical favicon rather than Expo default branding',()=>{
 const app=JSON.parse(readFileSync('app.json','utf8')).expo;
 assert.equal(app.web.favicon,'./assets/stuora-favicon.png');
 assert.equal(app.web.themeColor,'#17152F');
 assert.equal(app.name,'GISMATE');
 assert.equal(app.web.name,'GISMATE');
 assert.equal(app.web.shortName,'GISMATE');
 const bytes=readFileSync('assets/stuora-favicon.png');
 assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 assert.equal(bytes.readUInt32BE(16),64);
 assert.equal(bytes.readUInt32BE(20),64);
});
