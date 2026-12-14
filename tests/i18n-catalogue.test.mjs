// Run with: node --experimental-strip-types --test tests/i18n-catalogue.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { de, en } from '../src/i18n/messages.ts';

const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
// Values that are deliberately the same in both languages.
const SAME_ON_PURPOSE = new Set(['mod.kindJob', 'community.mode.hybrid', 'community.mode.remote', 'account.bio', 'account.bioLabel', 'report.reason.spam', 'bot.area', 'verify.website', 'save.normal', 'section.uni']);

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
  assert.deepEqual([de['section.uni'], de['section.life'], de['section.business']], ['Uni', 'Leben', 'Karriere & Business']);
  assert.deepEqual(['Housing', 'Jobs', 'Events', 'Marketplace', 'Groups', 'Trips'].map(c => de[`category.${c}`]),
    ['Wohnen', 'Stellenangebote', 'Veranstaltungen', 'Marktplatz', 'Gruppen', 'Ausflüge']);
});
