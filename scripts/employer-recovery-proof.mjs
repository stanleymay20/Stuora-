// Proves the employer package rollback restores the pre-package schema (run from the repo root).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
const t=readFileSync('tests/database-gismate.test.mjs','utf8'); const boot=t.slice(t.indexOf('await db.exec(`')+15);
const db=new PGlite(); await db.exec(boot.slice(0,boot.indexOf('`);')));
const dir='supabase/migrations/';
for (const f of readdirSync(dir).filter(f=>f.endsWith('.sql') && f<='20261212071000_cover_foreign_keys.sql').sort()) await db.exec(readFileSync(dir+f,'utf8'));
const cat=readFileSync(new URL('./schema-catalog.sql', import.meta.url),'utf8');
const authq="select tgname||':'||tgfoid::regprocedure::text||':'||md5(pg_get_triggerdef(oid)) x from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal order by 1";
const snap=async()=>({cat:new Map((await db.query(cat)).rows.map(r=>[r.t+' '+r.k,r.v])), auth:(await db.query(authq)).rows.map(r=>r.x)});
const before=await snap();
const up=['20261212120000_employer_review','20261212130000_employer_review_hardening'];
for (const f of up) await db.exec(readFileSync(dir+f+'.sql','utf8'));
for (const f of [...up].reverse()) await db.exec(readFileSync('supabase/rollback/'+f+'.down.sql','utf8'));
const after=await snap();
const diff=[];
for (const k of new Set([...before.cat.keys(),...after.cat.keys()])) if (before.cat.get(k)!==after.cat.get(k)) diff.push([k,before.cat.get(k)??'(absent)',after.cat.get(k)??'(absent)']);
console.log('export_my_data before/after:', before.cat.get('F public.export_my_data()'), after.cat.get('F public.export_my_data()'));
console.log('catalogue differences after install+rollback:', diff.length); for (const d of diff) console.log('  ',d.join(' | '));
console.log('auth.users triggers before:', before.auth, 'after:', after.auth);
// Second cycle: reinstall then roll back again must reach the same state.
for (const f of up) await db.exec(readFileSync(dir+f+'.sql','utf8'));
for (const f of [...up].reverse()) await db.exec(readFileSync('supabase/rollback/'+f+'.down.sql','utf8'));
const again=await snap(); let d2=0; for (const k of new Set([...after.cat.keys(),...again.cat.keys()])) if (after.cat.get(k)!==again.cat.get(k)) d2++;
console.log('second cycle differences vs first rollback:', d2, 'auth triggers:', again.auth.length);
