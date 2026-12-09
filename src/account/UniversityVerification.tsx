import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ServiceError } from '../backend/externalData';
import {
  confirmInstitutionCode, removeAffiliation, requestInstitution, sendInstitutionCode, type StudentVerification,
} from './verification';

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { timeZone: 'Europe/Berlin' });

/**
 * Optional: prove you study somewhere by receiving a code at your university
 * address. The address stays private to you and is separate from your login.
 */
export default function UniversityVerification({ state, loading, failed, onChanged }: {
  state: StudentVerification | null; loading: boolean; failed: boolean; onChanged: () => void;
}) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [notice, setNotice] = useState('');
  const [requestOpen, setRequestOpen] = useState(false);
  const [uni, setUni] = useState({ name: '', domain: '', country: '', website: '' });

  async function run(task: () => Promise<void>) {
    setBusy(true); setIssue(''); setNotice('');
    try { await task(); } catch (e) {
      setIssue(e instanceof ServiceError ? e.message : 'Something went wrong. Try again.');
    } finally { setBusy(false); }
  }
  const send = () => run(async () => {
    const r = await sendInstitutionCode(email);
    setStep('code'); setCode('');
    setNotice(`We sent an 8-digit code to ${email.trim().toLowerCase()}${r.institution ? ` (${r.institution})` : ''}. It is valid for 15 minutes.`);
  });
  const confirm = () => run(async () => {
    const r = await confirmInstitutionCode(code);
    if (!r.ok) { setIssue(r.message); return; }
    setStep('email'); setEmail(''); setCode('');
    setNotice(r.verifiedStudent ? 'Verified. Student-only features are now open to you.'
      : 'Address confirmed. Student status at this institution needs a separate review, which is not available yet.');
    onChanged();
  });
  const remove = (id: string) => run(async () => { await removeAffiliation(id); setNotice('Address removed.'); onChanged(); });
  const submitRequest = () => run(async () => {
    await requestInstitution(uni.name, uni.domain, uni.country, uni.website);
    setRequestOpen(false); setUni({ name: '', domain: '', country: '', website: '' });
    setNotice('Thanks. An administrator will check the university and its student email domain.');
    onChanged();
  });

  const verified = state?.verified_student === true;
  return <View style={s.card} testID="university-verification">
    <Text accessibilityRole="header" style={s.heading}>Student verification (optional)</Text>
    {loading && !state ? <ActivityIndicator /> : null}
    {failed && !state ? <Text accessibilityRole="alert" style={s.error}>Your verification status could not be loaded. Try again later.</Text> : null}
    <Text style={s.body}>{verified
      ? state?.via_login_email ? 'You are a verified student through your GISMA login email.' : 'You are a verified student.'
      : 'GISMATE is open to everyone. Verify a university email to unlock student discounts and student-only communities and opportunities. Your university address is never shown to other members.'}</Text>

    {state?.affiliations.map(a => <View key={a.id} style={s.row}>
      <View style={s.rowText}>
        <Text style={s.rowTitle}>{a.institution}</Text>
        <Text style={s.meta}>{a.email} · {a.grants_student ? `Student until ${date(a.expires_at)}` : 'Address confirmed · student status needs review'}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${a.email}`} disabled={busy} onPress={() => void remove(a.id)}>
        <Text style={s.link}>Remove</Text>
      </Pressable>
    </View>)}

    {step === 'email' ? <>
      <Text style={s.label}>University email</Text>
      <TextInput accessibilityLabel="University email" autoCapitalize="none" autoComplete="email" keyboardType="email-address"
        placeholder="name@student.university.edu" value={email} onChangeText={setEmail} editable={!busy} style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel="Send verification code" disabled={busy || !email.trim()}
        onPress={() => void send()} style={[s.button, (busy || !email.trim()) && s.disabled]}>
        <Text style={s.buttonText}>{busy ? 'Please wait…' : 'Send code'}</Text>
      </Pressable>
    </> : <>
      <Text style={s.label}>8-digit code</Text>
      <TextInput accessibilityLabel="Verification code" keyboardType="number-pad" autoComplete="one-time-code" maxLength={8}
        value={code} onChangeText={setCode} editable={!busy} style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel="Confirm code" disabled={busy || code.length !== 8}
        onPress={() => void confirm()} style={[s.button, (busy || code.length !== 8) && s.disabled]}>
        <Text style={s.buttonText}>{busy ? 'Please wait…' : 'Confirm'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setStep('email'); setIssue(''); setNotice(''); }}>
        <Text style={s.link}>Use a different address or send a new code</Text>
      </Pressable>
    </>}
    {issue ? <Text accessibilityRole="alert" style={s.error}>{issue}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text> : null}

    {state?.pending_requests.length ? <Text style={s.meta}>
      Requested: {state.pending_requests.map(r => `${r.institution_name} (${r.email_domain})`).join(', ')}
    </Text> : null}
    {!requestOpen ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => setRequestOpen(true)}>
      <Text style={s.link}>My university is not supported yet</Text>
    </Pressable> : <View style={s.request}>
      <Text style={s.label}>University name</Text>
      <TextInput accessibilityLabel="University name" maxLength={200} value={uni.name} onChangeText={name => setUni(u => ({ ...u, name }))} editable={!busy} style={s.input} />
      <Text style={s.label}>Student email domain</Text>
      <TextInput accessibilityLabel="Student email domain" autoCapitalize="none" placeholder="student.university.edu" maxLength={253}
        value={uni.domain} onChangeText={domain => setUni(u => ({ ...u, domain }))} editable={!busy} style={s.input} />
      <Text style={s.label}>Country code (optional)</Text>
      <TextInput accessibilityLabel="Country code" autoCapitalize="characters" placeholder="DE" maxLength={2}
        value={uni.country} onChangeText={country => setUni(u => ({ ...u, country }))} editable={!busy} style={s.input} />
      <Text style={s.label}>Website (optional)</Text>
      <TextInput accessibilityLabel="University website" autoCapitalize="none" placeholder="https://…" maxLength={300}
        value={uni.website} onChangeText={website => setUni(u => ({ ...u, website }))} editable={!busy} style={s.input} />
      <Pressable accessibilityRole="button" accessibilityLabel="Send university request" disabled={busy || !uni.name.trim() || !uni.domain.trim()}
        onPress={() => void submitRequest()} style={[s.button, (busy || !uni.name.trim() || !uni.domain.trim()) && s.disabled]}>
        <Text style={s.buttonText}>Send request</Text>
      </Pressable>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => setRequestOpen(false)}><Text style={s.link}>Cancel</Text></Pressable>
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
