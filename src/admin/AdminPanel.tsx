import { EmployerPanel } from '../community/EmployerPanel';
import { features } from '../backend/features';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../backend/supabase';
import type { Database } from '../backend/database.types';

type Policy = Database['public']['Enums']['institution_domain_policy'];
type Request = Database['public']['Functions']['admin_list_institution_requests']['Returns'][number];
type Affiliation = Database['public']['Functions']['admin_find_student_affiliations']['Returns'][number];

const POLICIES: { value: Policy; label: string; hint: string }[] = [
  { value: 'students', label: 'Students only', hint: 'Only students receive addresses on this domain. Verifying grants student status.' },
  { value: 'mixed', label: 'Staff and students', hint: 'Ownership is recorded; student status waits for manual review.' },
  { value: 'staff', label: 'Staff only', hint: 'Never grants student status.' },
];

const short = (message: string, fallback: string) => (message && message.length < 160 ? message : fallback);

function PolicyPicker({ value, onChange, label }: { value: Policy | null; onChange: (p: Policy) => void; label: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.actions}>
      {POLICIES.map(p => (
        <Pressable key={p.value} accessibilityRole="radio" accessibilityState={{ checked: value === p.value }} aria-checked={value === p.value}
          accessibilityHint={p.hint} onPress={() => onChange(p.value)}
          style={[styles.chip, value === p.value && styles.chipOn]}>
          <Text style={[styles.chipText, value === p.value && styles.chipTextOn]}>{p.label}</Text>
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
  const [requests, setRequests] = useState<Request[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState('');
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

  const run = async (key: string, task: () => Promise<string>) => {
    if (lock.current) return;
    lock.current = true; setBusy(key);
    try { setMessage(await task()); } finally { lock.current = false; setBusy(null); }
  };

  const review = (r: Request, decision: 'approve' | 'reject') => run(r.id, async () => {
    const note = (notes[r.id] ?? '').trim();
    if (note.length < 5) return 'Write a note of at least 5 characters.';
    const chosen = policy[r.id] ?? null;
    if (decision === 'approve' && !chosen) return 'Choose who receives addresses on this domain before approving.';
    const { error } = await supabase.rpc('admin_review_institution_request', {
      p_request: r.id, p_decision: decision, p_note: note,
      p_policy: decision === 'approve' ? chosen : null, p_include_subdomains: subdomains[r.id] ?? false,
    });
    if (error) return short(error.message, 'The decision could not be saved.');
    setRequests(list => list.filter(x => x.id !== r.id));
    return decision === 'approve' ? `${r.institution_name} (${r.email_domain}) added.` : 'Request declined.';
  });

  const addDomain = () => run('domain', async () => {
    if (domain.name.trim().length < 2 || !domain.domain.trim()) return 'Enter the university name and its email domain.';
    if (!domainPolicy) return 'Choose who receives addresses on this domain.';
    const website = domain.website.trim();
    if (website && !/^https:\/\//.test(website)) return 'The website must start with https://';
    const { error } = await supabase.rpc('admin_upsert_institution_domain', {
      p_institution_name: domain.name.trim(), p_country_code: domain.country.trim().toUpperCase() || null,
      p_website: website || null, p_domain: domain.domain.trim().toLowerCase().replace(/^.*@/, ''),
      p_policy: domainPolicy, p_include_subdomains: false, p_active: true,
    });
    if (error) return short(error.message, 'The domain could not be saved.');
    setDomain({ name: '', country: '', website: '', domain: '' }); setDomainPolicy(null);
    return 'University domain saved.';
  });

  const search = () => run('search', async () => {
    if (query.trim().length < 3) return 'Search with at least 3 characters of the university address.';
    const { data, error } = await supabase.rpc('admin_find_student_affiliations', { p_query: query.trim() });
    if (error) return short(error.message, 'The search failed.');
    setFound(data ?? []);
    return data?.length ? '' : 'No verified addresses match.';
  });

  const revoke = (a: Affiliation) => run(a.id, async () => {
    const reason = (revokeReason[a.id] ?? '').trim();
    if (reason.length < 5) return 'Write a reason of at least 5 characters.';
    const { error } = await supabase.rpc('admin_revoke_student_affiliation', { p_affiliation: a.id, p_reason: reason });
    if (error) return short(error.message, 'The address could not be revoked.');
    setFound(list => (list ?? []).map(x => (x.id === a.id ? { ...x, revoked_at: new Date().toISOString(), revoked_by_admin: true } : x)));
    return `${a.email} revoked. It cannot be verified again.`;
  });

  return (
    <View style={styles.card} testID="admin-panel">
      <Text accessibilityRole="header" style={styles.title}>GISMATE administration</Text>
      <Text style={styles.hint}>Check each university's own IT or admissions pages before choosing a policy. A general university domain is usually shared by staff and students.</Text>
      {message ? <Text accessibilityRole="alert" style={styles.status}>{message}</Text> : null}

      {features.employerReview ? <EmployerPanel review /> : null}
      <Text accessibilityRole="header" style={styles.subtitle}>University requests</Text>
      {state === 'loading' ? <Text style={styles.hint}>Loading requests…</Text> : null}
      {state === 'error' ? <Text style={styles.error}>Requests could not be loaded.</Text> : null}
      {state === 'ready' && !requests.length ? <Text style={styles.hint}>No pending requests.</Text> : null}
      {requests.map(r => (
        <View key={r.id} style={styles.item} testID="admin-request">
          <Text style={styles.name}>{r.institution_name}</Text>
          <Text style={styles.meta}>@{r.email_domain}{r.country_code ? ` · ${r.country_code}` : ''} · {new Date(r.created_at).toLocaleDateString()}</Text>
          {r.website ? <Text style={styles.details} selectable>{r.website}</Text> : null}
          <PolicyPicker label={`Policy for ${r.email_domain}`} value={policy[r.id] ?? null} onChange={p => setPolicy(x => ({ ...x, [r.id]: p }))} />
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: subdomains[r.id] ?? false }} aria-checked={subdomains[r.id] ?? false}
            onPress={() => setSubdomains(x => ({ ...x, [r.id]: !(x[r.id] ?? false) }))} style={styles.check}>
            <Text style={styles.details}>{subdomains[r.id] ? '☑' : '☐'} Include subdomains (for example stud.{r.email_domain})</Text>
          </Pressable>
          <TextInput accessibilityLabel={`Note for ${r.institution_name}`} value={notes[r.id] ?? ''} maxLength={500}
            onChangeText={t => setNotes(x => ({ ...x, [r.id]: t }))} placeholder="Note (shown to the requester)"
            placeholderTextColor="#6B7287" style={styles.input} />
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void review(r, 'approve')} style={[styles.button, busy !== null && styles.disabled]}>
              <Text style={styles.buttonText}>Approve</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void review(r, 'reject')} style={[styles.button, styles.danger, busy !== null && styles.disabled]}>
              <Text style={[styles.buttonText, styles.dangerText]}>Decline</Text>
            </Pressable>
          </View>
        </View>
      ))}
      <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.button}><Text style={styles.buttonText}>Refresh requests</Text></Pressable>

      <Text accessibilityRole="header" style={styles.subtitle}>Add or change a university domain</Text>
      <TextInput accessibilityLabel="University name" value={domain.name} maxLength={200} onChangeText={t => setDomain(d => ({ ...d, name: t }))}
        placeholder="University name" placeholderTextColor="#6B7287" style={styles.input} />
      <TextInput accessibilityLabel="Email domain" value={domain.domain} maxLength={253} autoCapitalize="none" autoCorrect={false}
        onChangeText={t => setDomain(d => ({ ...d, domain: t }))} placeholder="Email domain, e.g. student.uni-example.de" placeholderTextColor="#6B7287" style={styles.input} />
      <TextInput accessibilityLabel="Country code" value={domain.country} maxLength={2} autoCapitalize="characters"
        onChangeText={t => setDomain(d => ({ ...d, country: t }))} placeholder="Country (DE)" placeholderTextColor="#6B7287" style={styles.input} />
      <TextInput accessibilityLabel="University website" value={domain.website} maxLength={300} autoCapitalize="none" autoCorrect={false}
        onChangeText={t => setDomain(d => ({ ...d, website: t }))} placeholder="https://…" placeholderTextColor="#6B7287" style={styles.input} />
      <PolicyPicker label="Policy for the new domain" value={domainPolicy} onChange={setDomainPolicy} />
      <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void addDomain()} style={[styles.button, busy !== null && styles.disabled]}>
        <Text style={styles.buttonText}>Save domain</Text>
      </Pressable>

      <Text accessibilityRole="header" style={styles.subtitle}>Verified university addresses</Text>
      <View style={styles.actions}>
        <TextInput accessibilityLabel="Search verified addresses" value={query} maxLength={320} autoCapitalize="none" autoCorrect={false}
          onChangeText={setQuery} onSubmitEditing={() => void search()} placeholder="Part of the university address"
          placeholderTextColor="#6B7287" style={[styles.input, styles.grow]} />
        <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void search()} style={[styles.button, busy !== null && styles.disabled]}>
          <Text style={styles.buttonText}>Search</Text>
        </Pressable>
      </View>
      {(found ?? []).map(a => (
        <View key={a.id} style={styles.item} testID="admin-affiliation">
          <Text style={styles.name}>{a.email}</Text>
          <Text style={styles.meta}>{a.institution} · {a.display_name ?? 'No profile name'} · {a.grants_student ? 'student status' : 'no student status'}
            {a.revoked_at ? ` · revoked${a.revoked_by_admin ? ' by an administrator' : ''}` : ` · valid until ${new Date(a.expires_at).toLocaleDateString()}`}</Text>
          {!a.revoked_at ? (
            <>
              <TextInput accessibilityLabel={`Reason for revoking ${a.email}`} value={revokeReason[a.id] ?? ''} maxLength={200}
                onChangeText={t => setRevokeReason(x => ({ ...x, [a.id]: t }))} placeholder="Reason (kept with the record)"
                placeholderTextColor="#6B7287" style={styles.input} />
              <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void revoke(a)} style={[styles.button, styles.danger, busy !== null && styles.disabled]}>
                <Text style={[styles.buttonText, styles.dangerText]}>Revoke</Text>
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
