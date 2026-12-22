import { readFileSync } from 'node:fs';
// Run with: node --experimental-strip-types --test tests/i18n-catalogue.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { de, en } from '../src/i18n/messages.ts';

const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
// Values that are deliberately the same in both languages.
const SAME_ON_PURPOSE = new Set(['mod.kindJob', 'republish.kind.job', 'community.mode.hybrid', 'community.mode.remote', 'account.bio', 'account.bioLabel', 'report.reason.spam', 'bot.area', 'verify.website', 'save.normal', 'section.uni']);

test('German and English catalogues have exactly the same keys', () => {
  assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort());
});
test('every string is non-empty and keeps the same placeholders', () => {
  for (const key of Object.keys(en)) {
    assert.ok(en[key].trim() && de[key].trim(), key);
    assert.deepEqual(placeholders(de[key]), placeholders(en[key]), key);
  }
});
test('nothing is left untranslated by accident', () => {
  const same = Object.keys(en).filter(key => en[key] === de[key] && !SAME_ON_PURPOSE.has(key));
  assert.deepEqual(same, []);
});
test('Stanley\'s required German names are used', () => {
  assert.deepEqual([de['section.uni'], de['section.life'], de['section.business']], ['Hochschule', 'Campusleben', 'Karriere & Marktplatz']);
  assert.deepEqual(['Housing', 'Jobs', 'Events', 'Marketplace', 'Groups', 'Trips'].map(c => de[`category.${c}`]),
    ['Wohnen', 'Stellenangebote', 'Veranstaltungen', 'Marktplatz', 'Gruppen', 'Ausflüge']);
});

test('Edge Functions do not ask open members for a GISMA account, and their access sentence is translated', () => {
  const root = new URL('../', import.meta.url);
  const catalogue = readFileSync(new URL('src/i18n/messages.ts', root), 'utf8');
  for (const name of ['stuora-assistant', 'external-data']) {
    const source = readFileSync(new URL(`supabase/functions/${name}/index.ts`, root), 'utf8');
    assert.doesNotMatch(source, /GISMA (student|account)/, `${name}: access follows GISMATE membership`);
    const sentence = source.match(/"STUDENT_REQUIRED", "([^"]+)"/)?.[1];
    assert.ok(sentence && catalogue.includes(`'${sentence}'`), `${name}: sentence is in the catalogue`);
  }
});
