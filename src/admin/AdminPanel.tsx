import { EmployerPanel } from '../community/EmployerPanel';
import { features } from '../backend/features';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../backend/supabase';
import type { Database } from '../backend/database.types';
import { localeTag, translateKnown, useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';

type Policy = Database['public']['Enums']['institution_domain_policy'];
type Request = Database['public']['Functions']['admin_list_institution_requests']['Returns'][number];
type Affiliation = Database['public']['Functions']['admin_find_student_affiliations']['Returns'][number];

const POLICIES: Policy[] = ['students', 'mixed', 'staff'];

/** A status line: a catalogue key (translated at render) or short server text shown as sent. */
type Note = { key: MessageKey; vars?: Record<string, string> } | { raw: string } | null;
const k = (key: MessageKey, vars?: Record<string, string>): Note => ({ key, vars });
const short = (message: string, fallback: MessageKey): Note => (message && message.length < 160 ? { raw: message } : k(fallback));

function PolicyPicker({ value, onChange, label }: { value: Policy | null; onChange: (p: Policy) => void; label: string }) {
  const { t } = useLanguage();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.actions}>
      {POLICIES.map(p => (
        <Pressable key={p} accessibilityRole="radio" accessibilityState={{ checked: value === p }} aria-checked={value === p}
          accessibilityHint={t(`admin.policy.${p}.hint` as MessageKey)} onPress={() => onChange(p)}
          style={[styles.chip, value === p && styles.chipOn]}>
          <Text style={[styles.chipText, value === p && styles.chipTextOn]}>{t(`admin.policy.${p}` as MessageKey)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Platform administration (owner and admins). Shown only when the server says
 * the caller is an administrator; every action is checked again on the server.
 * Moderation lives separately in the moderation queue.
 */
export function AdminPanel() {
  const { t, language } = useLanguage();
  const date = (value: string) => new Date(value).toLocaleDateString(localeTag(language));
  const [requests, setRequests] = useState<Request[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState<Note>(null);
  // Raw text here is always server text (never user content), so known sentences are translated.
  const shown = !message ? '' : 'raw' in message ? translateKnown(language, message.raw) : t(message.key, message.vars);
  const [policy, setPolicy] = useState<Record<string, Policy>>({});
  const [subdomains, setSubdomains] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const lock = useRef(false);

  const [domain, setDomain] = useState({ name: '', country: '', website: '', domain: '' });
  const [domainPolicy, setDomainPolicy] = useState<Policy | null>(null);

  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Affiliation[] | null>(null);
  const [revokeReason, setRevokeReason] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setState('loading');
    const { data, error } = await supabase.rpc('admin_list_institution_requests');
    if (error) { setState('error'); return; }
    setRequests(data ?? []); setState('ready');
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, task: () => Promise<Note>) => {
    if (lock.current) return;
    lock.current = true; setBusy(key);
    try { setMessage(await task()); } finally { lock.current = false; setBusy(null); }
  };

  const review = (r: Request, decision: 'approve' | 'reject') => run(r.id, async () => {
    const note = (notes[r.id] ?? '').trim();
    if (note.length < 5) return k('admin.noteShort');
    const chosen = policy[r.id] ?? null;
    if (decision === 'approve' && !chosen) return k('admin.choosePolicyFirst');
    const { error } = await supabase.rpc('admin_review_institution_request', {
      p_request: r.id, p_decision: decision, p_note: note,
      p_policy: decision === 'approve' ? chosen : null, p_include_subdomains: subdomains[r.id] ?? false,
    });
    if (error) return short(error.message, 'admin.decisionFailed');
    setRequests(list => list.filter(x => x.id !== r.id));
    return decision === 'approve' ? k('admin.added', { name: r.institution_name, domain: r.email_domain }) : k('admin.declined');
  });

  const addDomain = () => run('domain', async () => {
    if (domain.name.trim().length < 2 || !domain.domain.trim()) return k('admin.nameDomain');
    if (!domainPolicy) return k('admin.choosePolicy');
    const website = domain.website.trim();
    if (website && !/^https:\/\//.test(website)) return k('admin.https');
    const { error } = await supabase.rpc('admin_upsert_institution_domain', {
      p_institution_name: domain.name.trim(), p_country_code: domain.country.trim().toUpperCase() || null,
      p_website: website || null, p_domain: domain.domain.trim().toLowerCase().replace(/^.*@/, ''),
      p_policy: domainPolicy, p_include_subdomains: false, p_active: true,
    });
    if (error) return short(error.message, 'admin.domainFailed');
    setDomain({ name: '', country: '', website: '', domain: '' }); setDomainPolicy(null);
    return k('admin.domainSaved');
  });

  const search = () => run('search', async () => {
    if (query.trim().length < 3) return k('admin.searchShort');
    const { data, error } = await supabase.rpc('admin_find_student_affiliations', { p_query: query.trim() });
    if (error) return short(error.message, 'admin.searchFailed');
    setFound(data ?? []);
    return data?.length ? null : k('admin.noMatch');
  });

  const revoke = (a: Affiliation) => run(a.id, async () => {
    const reason = (revokeReason[a.id] ?? '').trim();
    if (reason.length < 5) return k('admin.reasonShort');
    const { error } = await supabase.rpc('admin_revoke_student_affiliation', { p_affiliation: a.id, p_reason: reason });
    if (error) return short(error.message, 'admin.revokeFailed');
    setFound(list => (list ?? []).map(x => (x.id === a.id ? { ...x, revoked_at: new Date().toISOString(), revoked_by_admin: true } : x)));
    return k('admin.revoked', { email: a.email });
  });

  return (
    <View style={styles.card} testID="admin-panel">
      <Text accessibilityRole="header" style={styles.title}>{t('admin.title')}</Text>
      <Text style={styles.hint}>{t('admin.hint')}</Text>
      {shown ? <Text accessibilityRole="alert" style={styles.status}>{shown}</Text> : null}

      {features.employerReview ? <EmployerPanel review /> : null}
      <Text accessibilityRole="header" style={styles.subtitle}>{t('admin.requests')}</Text>
      {state === 'loading' ? <Text style={styles.hint}>{t('admin.loading')}</Text> : null}
      {state === 'error' ? <Text style={styles.error}>{t('admin.loadFailed')}</Text> : null}
      {state === 'ready' && !requests.length ? <Text style={styles.hint}>{t('admin.none')}</Text> : null}
      {requests.map(r => (
        <View key={r.id} style={styles.item} testID="admin-request">
          <Text style={styles.name}>{r.institution_name}</Text>
          <Text style={styles.meta}>@{r.email_domain}{r.country_code ? ` · ${r.country_code}` : ''} · {date(r.created_at)}</Text>
          {r.website ? <Text style={styles.details} selectable>{r.website}</Text> : null}
          <PolicyPicker label={t('admin.policyFor', { domain: r.email_domain })} value={policy[r.id] ?? null} onChange={p => setPolicy(x => ({ ...x, [r.id]: p }))} />
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: subdomains[r.id] ?? false }} aria-checked={subdomains[r.id] ?? false}
            onPress={() => setSubdomains(x => ({ ...x, [r.id]: !(x[r.id] ?? false) }))} style={styles.check}>
            <Text style={styles.details}>{subdomains[r.id] ? '☑' : '☐'} {t('admin.subdomains', { domain: r.email_domain })}</Text>
          </Pressable>
          <TextInput accessibilityLabel={t('admin.noteFor', { name: r.institution_name })} value={notes[r.id] ?? ''} maxLength={500}
            onChangeText={v => setNotes(x => ({ ...x, [r.id]: v }))} placeholder={t('admin.notePlaceholder')}
            placeholderTextColor="#6B7287" style={styles.input} />
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void review(r, 'approve')} style={[styles.button, busy !== null && styles.disabled]}>
              <Text style={styles.buttonText}>{t('admin.approve')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void review(r, 'reject')} style={[styles.button, styles.danger, busy !== null && styles.disabled]}>
              <Text style={[styles.buttonText, styles.dangerText]}>{t('admin.decline')}</Text>
            </Pressable>
          </View>
        </View>
      ))}
      <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.button}><Text style={styles.buttonText}>{t('admin.refresh')}</Text></Pressable>

      <Text accessibilityRole="header" style={styles.subtitle}>{t('admin.addDomain')}</Text>
      <TextInput accessibilityLabel={t('admin.uniName')} value={domain.name} maxLength={200} onChangeText={v => setDomain(d => ({ ...d, name: v }))}
        placeholder={t('admin.uniName')} placeholderTextColor="#6B7287" style={styles.input} />
      <TextInput accessibilityLabel={t('admin.emailDomain')} value={domain.domain} maxLength={253} autoCapitalize="none" autoCorrect={false}
        onChangeText={v => setDomain(d => ({ ...d, domain: v }))} placeholder={t('admin.emailDomainPlaceholder')} placeholderTextColor="#6B7287" style={styles.input} />
      <TextInput accessibilityLabel={t('admin.country')} value={domain.country} maxLength={2} autoCapitalize="characters"
        onChangeText={v => setDomain(d => ({ ...d, country: v }))} placeholder={t('admin.countryPlaceholder')} placeholderTextColor="#6B7287" style={styles.input} />
      <TextInput accessibilityLabel={t('admin.website')} value={domain.website} maxLength={300} autoCapitalize="none" autoCorrect={false}
        onChangeText={v => setDomain(d => ({ ...d, website: v }))} placeholder="https://…" placeholderTextColor="#6B7287" style={styles.input} />
      <PolicyPicker label={t('admin.newPolicy')} value={domainPolicy} onChange={setDomainPolicy} />
      <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void addDomain()} style={[styles.button, busy !== null && styles.disabled]}>
        <Text style={styles.buttonText}>{t('admin.saveDomain')}</Text>
      </Pressable>

      <Text accessibilityRole="header" style={styles.subtitle}>{t('admin.verified')}</Text>
      <View style={styles.actions}>
        <TextInput accessibilityLabel={t('admin.searchLabel')} value={query} maxLength={320} autoCapitalize="none" autoCorrect={false}
          onChangeText={setQuery} onSubmitEditing={() => void search()} placeholder={t('admin.searchPlaceholder')}
          placeholderTextColor="#6B7287" style={[styles.input, styles.grow]} />
        <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void search()} style={[styles.button, busy !== null && styles.disabled]}>
          <Text style={styles.buttonText}>{t('admin.search')}</Text>
        </Pressable>
      </View>
      {(found ?? []).map(a => (
        <View key={a.id} style={styles.item} testID="admin-affiliation">
          <Text style={styles.name}>{a.email}</Text>
          <Text style={styles.meta}>{a.institution} · {a.display_name ?? t('admin.noName')} · {t(a.grants_student ? 'admin.student' : 'admin.noStudent')}
            {a.revoked_at ? t(a.revoked_by_admin ? 'admin.revokedByAdmin' : 'admin.revokedMeta') : t('admin.validUntil', { date: date(a.expires_at) })}</Text>
          {!a.revoked_at ? (
            <>
              <TextInput accessibilityLabel={t('admin.reasonFor', { email: a.email })} value={revokeReason[a.id] ?? ''} maxLength={200}
                onChangeText={v => setRevokeReason(x => ({ ...x, [a.id]: v }))} placeholder={t('admin.reasonPlaceholder')}
                placeholderTextColor="#6B7287" style={styles.input} />
              <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void revoke(a)} style={[styles.button, styles.danger, busy !== null && styles.disabled]}>
                <Text style={[styles.buttonText, styles.dangerText]}>{t('admin.revoke')}</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#E9EAF1', padding: 16, gap: 10 },
  title: { fontSize: 18, fontWeight: '900', color: '#11162F' },
  subtitle: { fontSize: 15, fontWeight: '900', color: '#11162F', marginTop: 8 },
  name: { fontSize: 14, fontWeight: '800', color: '#11162F' },
  hint: { fontSize: 13, color: '#4A5166' },
  status: { fontSize: 13, color: '#0E6B45' },
  error: { fontSize: 13, color: '#A3123A' },
  item: { borderTopWidth: 1, borderTopColor: '#E9EAF1', paddingTop: 10, gap: 6 },
  meta: { fontSize: 12, color: '#4A5166', fontWeight: '700' },
  details: { fontSize: 13, color: '#3D4459', lineHeight: 19 },
  input: { minHeight: 44, borderWidth: 1, borderColor: '#D8DAE5', borderRadius: 10, paddingHorizontal: 10, fontSize: 13, color: '#11162F' },
  grow: { flexGrow: 1, flexBasis: 200 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  check: { minHeight: 44, justifyContent: 'center' },
  chip: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#D8DAE5' },
  chipOn: { backgroundColor: '#11162F', borderColor: '#11162F' },
  chipText: { fontSize: 12, fontWeight: '800', color: '#3D4459' },
  chipTextOn: { color: '#FFFFFF' },
  button: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 10, backgroundColor: '#EEE9FF', alignSelf: 'flex-start' },
  buttonText: { color: '#4325C9', fontWeight: '800', fontSize: 12 },
  danger: { backgroundColor: '#FCE8EE' },
  dangerText: { color: '#8A1C3A' },
  disabled: { opacity: 0.55 },
});
