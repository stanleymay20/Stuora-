import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertLegalReady, readOperatorConfig, legalDraftNotice } from '../scripts/load-legal-config.mjs';

const complete = {
  EXPO_PUBLIC_STUORA_OPERATOR_NAME: 'GISMATE UG (haftungsbeschränkt)',
  EXPO_PUBLIC_STUORA_OPERATOR_ADDRESS: 'Musterstraße 1, 50667 Köln, Germany',
  EXPO_PUBLIC_STUORA_OPERATOR_EMAIL: 'hello@stuora.de',
  EXPO_PUBLIC_STUORA_OPERATOR_REPRESENTATIVE: 'Jane Founder',
  EXPO_PUBLIC_STUORA_PRIVACY_CONTACT: 'privacy@stuora.de',
  EXPO_PUBLIC_STUORA_SUPERVISORY_AUTHORITY: 'LDI NRW',
  EXPO_PUBLIC_STUORA_LEGAL_REVIEWED: 'confirmed',
  EXPO_PUBLIC_STUORA_WEB_HOST: 'Cloudflare, Inc.',
  EXPO_PUBLIC_STUORA_EMAIL_PROVIDER: 'Brevo (Sendinblue SAS, France)',
};

test('production refuses placeholder or unreviewed legal pages; other modes only warn in-page', () => {
  assert.throws(() => assertLegalReady('production', {}), /production requires completed legal pages/);
  assert.throws(() => assertLegalReady('production', { ...complete, EXPO_PUBLIC_STUORA_LEGAL_REVIEWED: '' }), /LEGAL_REVIEWED/);
  assert.throws(() => assertLegalReady('production', { ...complete, EXPO_PUBLIC_STUORA_OPERATOR_EMAIL: 'ops@example.com' }));
  assert.throws(() => assertLegalReady('production', { ...complete, EXPO_PUBLIC_STUORA_OPERATOR_ADDRESS: 'TODO' }));
  assert.throws(() => assertLegalReady('production', { ...complete, EXPO_PUBLIC_STUORA_WEB_HOST: '' }), /WEB_HOST/);
  assert.throws(() => assertLegalReady('production', { ...complete, EXPO_PUBLIC_STUORA_EMAIL_PROVIDER: '' }), /EMAIL_PROVIDER/);
  assert.doesNotThrow(() => assertLegalReady('production', complete));
  for (const mode of ['staging', 'test', 'development']) assert.doesNotThrow(() => assertLegalReady(mode, {}));
  const draft = readOperatorConfig({});
  assert.equal(draft.placeholder, true);
  assert.match(draft.name, /to be completed by the operator/);
  assert.equal(readOperatorConfig(complete).placeholder, false);
});

test('a provider placeholder flags the preview and blocks production even with a review flag', () => {
  for (const suffix of ['WEB_HOST', 'EMAIL_PROVIDER']) {
    const key = 'EXPO_PUBLIC_STUORA_' + suffix;
    for (const value of ['   ', 'TODO', 'tbd', 'Placeholder', 'mail.example.net', '[[pending]]']) {
      const env = { ...complete, [key]: value };
      assert.equal(readOperatorConfig(env).placeholder, true);
      assert.throws(() => assertLegalReady('production', env), new RegExp(key));
      assert.doesNotThrow(() => assertLegalReady('staging', env));
    }
  }
});

test('register and VAT ID may be omitted, but cannot publish draft strings', () => {
  for (const key of ['EXPO_PUBLIC_STUORA_OPERATOR_REGISTER', 'EXPO_PUBLIC_STUORA_OPERATOR_VAT_ID']) {
    assert.doesNotThrow(() => assertLegalReady('production', { ...complete, [key]: '' }));
    assert.throws(() => assertLegalReady('production', { ...complete, [key]: 'TBD' }), new RegExp(key));
  }
});

test('legal draft notice covers all operator and review combinations in both languages', () => {
  for (const language of ['en', 'de']) {
    const incomplete = language === 'de' ? /Betreiberangaben sind noch nicht vollständig/ : /operator details are not complete yet/;
    const unreviewed = language === 'de' ? /noch nicht rechtlich geprüft/ : /has not been legally reviewed yet/;
    for (const placeholder of [true, false]) {
      for (const legalReviewed of [true, false]) {
        const notice = legalDraftNotice({ placeholder, legalReviewed }, language);
        assert.equal(incomplete.test(notice), placeholder);
        assert.equal(unreviewed.test(notice), !legalReviewed);
        assert.equal(notice === '', !placeholder && legalReviewed);
      }
    }
  }
});
