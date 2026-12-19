import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ServiceError } from '../backend/externalData';
import {
  confirmInstitutionCode, removeAffiliation, requestInstitution, sendInstitutionCode, type StudentVerification,
} from './verification';
import { VerificationError } from './verification';
import { localeTag, translateKnown, useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';

// A message key (translated at render), or text a server function produced ({ raw }).
type Copy = { key: MessageKey; vars?: Record<string, string | number> } | { raw: string } | null;

const date = (iso: string, locale: string) => new Date(iso).toLocaleDateString(locale, { timeZone: 'Europe/Berlin' });

/**
 * Optional: prove you study somewhere by receiving a code at your university
 * address. The address stays private to you and is separate from your login.
 */
export default function UniversityVerification({ state, loading, failed, onChanged }: {
  state: StudentVerification | null; loading: boolean; failed: boolean; onChanged: () => void;
}) {
  const { t, language } = useLanguage();
  const show = (c: Copy) => !c ? '' : 'raw' in c ? translateKnown(language, c.raw) : t(c.key, c.vars);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Copy>(null);
  const [notice, setNotice] = useState<Copy>(null);
  const [requestOpen, setRequestOpen] = useState(false);
  const [uni, setUni] = useState({ name: '', domain: '', country: '', website: '' });

  async function run(task: () => Promise<void>) {
    setBusy(true); setIssue(null); setNotice(null);
    try { await task(); } catch (e) {
      // Our own errors carry a key; the institution-email function's text is shown as received.
      setIssue(e instanceof VerificationError ? { key: e.key } : e instanceof ServiceError ? { raw: e.message } : { key: 'verify.generic' });
    } finally { setBusy(false); }
  }
  const send = () => run(async () => {
    const r = await sendInstitutionCode(email);
    setStep('code'); setCode('');
    setNotice({ key: 'verify.sent', vars: { email: email.trim().toLowerCase(), institution: r.institution ? ` (${r.institution})` : '' } });
  });
  const confirm = () => run(async () => {
    const r = await confirmInstitutionCode(code);
    if (!r.ok) { setIssue({ key: r.key, vars: r.vars }); return; }
    setStep('email'); setEmail(''); setCode('');
    setNotice({ key: r.verifiedStudent ? 'verify.verified' : 'verify.addressConfirmed' });
    onChanged();
  });
  const remove = (id: string) => run(async () => { await removeAffiliation(id); setNotice({ key: 'verify.removed' }); onChanged(); });
  const submitRequest = () => run(async () => {
    await requestInstitution(uni.name, uni.domain, uni.country, uni.website);
    setRequestOpen(false); setUni({ name: '', domain: '', country: '', website: '' });
    setNotice({ key: 'verify.requested' });
    onChanged();
  });

  const verified = state?.verified_student === true;
  return <View style={s.card} testID="university-verification">
    <Text accessibilityRole="header" style={s.heading}>{t('verify.heading')}</Text>
    {loading && !state ? <ActivityIndicator /> : null}
    {failed && !state ? <Text accessibilityRole="alert" style={s.error}>{t('verify.loadFailed')}</Text> : null}
    <Text style={s.body}>{t(verified ? (state?.via_login_email ? 'verify.viaLogin' : 'verify.isVerified') : 'verify.intro')}</Text>

    {state?.affiliations.map(a => <View key={a.id} style={s.row}>
      <View style={s.rowText}>
        <Text style={s.rowTitle}>{a.institution}</Text>
        <Text style={s.meta}>{a.email} · {a.grants_student ? t('verify.studentUntil', { date: date(a.expires_at, localeTag(language)) }) : t('verify.needsReview')}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('verify.removeLabel', { email: a.email })} disabled={busy} onPress={() => void remove(a.id)}>
        <Text style={s.link}>{t('verify.remove')}</Text>
      </Pressable>
    </View>)}

    {step === 'email' ? <>
      <Text style={s.label}>{t('verify.email')}</Text>
      <TextInput accessibilityLabel={t('verify.email')} autoCapitalize="none" autoComplete="email" keyboardType="email-address"
        placeholder="name@student.university.edu" value={email} onChangeText={setEmail} editable={!busy} style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('verify.send')} disabled={busy || !email.trim()}
        onPress={() => void send()} style={[s.button, (busy || !email.trim()) && s.disabled]}>
        <Text style={s.buttonText}>{busy ? t('verify.wait') : t('verify.send')}</Text>
      </Pressable>
    </> : <>
      <Text style={s.label}>{t('verify.code')}</Text>
      <TextInput accessibilityLabel={t('verify.codeLabel')} keyboardType="number-pad" autoComplete="one-time-code" maxLength={8}
        value={code} onChangeText={setCode} editable={!busy} style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('verify.confirm')} disabled={busy || code.length !== 8}
        onPress={() => void confirm()} style={[s.button, (busy || code.length !== 8) && s.disabled]}>
        <Text style={s.buttonText}>{busy ? t('verify.wait') : t('verify.confirm')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setStep('email'); setIssue(null); setNotice(null); }}>
        <Text style={s.link}>{t('verify.different')}</Text>
      </Pressable>
    </>}
    {issue ? <Text accessibilityRole="alert" style={s.error}>{show(issue)}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={s.notice}>{show(notice)}</Text> : null}

    {state?.pending_requests.length ? <Text style={s.meta}>
      {t('verify.requestedList', { list: state.pending_requests.map(r => `${r.institution_name} (${r.email_domain})`).join(', ') })}
    </Text> : null}
    {!requestOpen ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => setRequestOpen(true)}>
      <Text style={s.link}>{t('verify.notSupported')}</Text>
    </Pressable> : <View style={s.request}>
      <Text style={s.label}>{t('verify.uniName')}</Text>
      <TextInput accessibilityLabel={t('verify.uniName')} maxLength={200} value={uni.name} onChangeText={name => setUni(u => ({ ...u, name }))} editable={!busy} style={s.input} />
      <Text style={s.label}>{t('verify.domain')}</Text>
      <TextInput accessibilityLabel={t('verify.domain')} autoCapitalize="none" placeholder="student.university.edu" maxLength={253}
        value={uni.domain} onChangeText={domain => setUni(u => ({ ...u, domain }))} editable={!busy} style={s.input} />
      <Text style={s.label}>{t('verify.country')}</Text>
      <TextInput accessibilityLabel={t('verify.countryLabel')} autoCapitalize="characters" placeholder="DE" maxLength={2}
        value={uni.country} onChangeText={country => setUni(u => ({ ...u, country }))} editable={!busy} style={s.input} />
      <Text style={s.label}>{t('verify.website')}</Text>
      <TextInput accessibilityLabel={t('verify.websiteLabel')} autoCapitalize="none" placeholder="https://…" maxLength={300}
        value={uni.website} onChangeText={website => setUni(u => ({ ...u, website }))} editable={!busy} style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('verify.sendRequest')} disabled={busy || !uni.name.trim() || !uni.domain.trim()}
        onPress={() => void submitRequest()} style={[s.button, (busy || !uni.name.trim() || !uni.domain.trim()) && s.disabled]}>
        <Text style={s.buttonText}>{t('verify.sendRequest')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setRequestOpen(false)}><Text style={s.link}>{t('verify.cancel')}</Text></Pressable>
    </View>}
  </View>;
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 16, padding: 16, gap: 8, backgroundColor: '#FAFAFE' },
  heading: { color: '#11162F', fontSize: 16, fontWeight: '800' },
  body: { color: '#454B68', fontSize: 14, lineHeight: 20 },
  label: { color: '#11162F', fontWeight: '700', marginTop: 4 },
  input: { borderWidth: 1, borderColor: '#D6D8E5', borderRadius: 12, paddingHorizontal: 12, minHeight: 48, backgroundColor: '#FFFFFF', color: '#11162F' },
  button: { backgroundColor: '#4930BB', borderRadius: 12, minHeight: 48, justifyContent: 'center', alignItems: 'center', marginTop: 4 },
  buttonText: { color: '#FFFFFF', fontWeight: '800' },
  disabled: { opacity: 0.5 },
  link: { color: '#4930BB', fontWeight: '700', paddingVertical: 8 },
  error: { color: '#B42318' },
  notice: { color: '#05603A' },
  meta: { color: '#5D6380', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  rowText: { flex: 1 },
  rowTitle: { color: '#11162F', fontWeight: '700' },
  request: { gap: 6 },
});
