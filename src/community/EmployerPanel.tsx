import React, { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuth } from '../account/AuthProvider';
import { supabase } from '../backend/supabase';
import type { Database } from '../backend/database.types';
import { ActivityComposer } from './ActivityActions';
import { employerErrorNotice } from './employerNotice';

type Entry = Database['public']['Functions']['employer_requests']['Returns'][number];
type Props = { review: true } | { review?: false; city: string; onPublished: () => void };

export function EmployerBadge({ listing }: { listing: string }) {
  const { session } = useAuth();
  const [verified, setVerified] = useState('');
  const key = session?.user.id + ':' + listing;
  useEffect(() => {
    let generation = 0;
    async function refresh() {
      const check = ++generation;
      setVerified('');
      if (!session || AppState.currentState === 'background') return;
      try {
        const { data, error } = await supabase.rpc('is_employer_job', { p_listing: listing });
        if (check === generation && !error && data === true) setVerified(key);
      } catch { /* No badge without a successful response. */ }
    }
    void refresh();
    const timer = setInterval(refresh, 60_000);
    const listener = AppState.addEventListener('change', refresh);
    return () => { generation++; clearInterval(timer); listener.remove(); };
  }, [key, listing, session]);
  return verified === key ? <Text style={s.title}>Posted by a verified employer</Text> : null;
}

export function EmployerPanel(props: Props) {
  const { session } = useAuth();
  return session ? <AccountPanel key={session.user.id} {...props} /> : null;
}

function AccountPanel(props: Props) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [company, setCompany] = useState('');
  const [domain, setDomain] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState('');
  const lock = useRef(false);
  async function run(action?: () => PromiseLike<{ error: unknown }>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true); setNotice(''); setConfirm('');
    try {
      if (action) {
        const { error } = await action();
        if (error) { setNotice(employerErrorNotice(error, !!props.review, 'action')); return; }
      }
      const result = await supabase.rpc('employer_requests', { p_review: !!props.review });
      if (result.error) { setEntries(null); setNotice(employerErrorNotice(result.error, !!props.review, 'status')); return; }
      if (!result.data) { setEntries(null); setNotice('Could not confirm the latest status. Refresh before retrying.'); return; }
      setEntries(result.data);
      if (action) setNotice(props.review ? 'Decision saved.' : 'Request sent for independent review.');
    } catch {
      setEntries(null);
      setNotice(employerErrorNotice(null, !!props.review, 'status'));
    } finally { lock.current = false; setBusy(false); }
  }
  const button = (label: string, press: () => void) =>
    <Pressable key={label} accessibilityRole="button" disabled={busy} onPress={press}
      style={[s.button, busy && { opacity: 0.6 }]}><Text style={s.label}>{label}</Text></Pressable>;
  const decision = (row: Entry, action: 'approved'|'rejected'|'revoked', label: string) => {
    const id = row.request_id + action;
    return button((confirm === id ? 'Confirm: ' : '') + label + ' ' + row.company, () => {
      if (confirm !== id) { setConfirm(id); return; }
      void run(() => supabase.rpc('decide_employer', { p_request: row.request_id, p_action: action }));
    });
  };
  return <View style={s.panel}>
    <Text accessibilityRole="header" style={s.title}>{props.review ? 'Employer review' : 'Hiring for your organisation?'}</Text>
    {button(entries ? 'Refresh employer status' : props.review ? 'Review employers' : 'Register or check employer status', () => void run())}
    {notice ? <Text accessibilityRole="alert">{notice}</Text> : null}
    {entries && (props.review ? <>
      <Text>Check the legal register and official website. Confirm this person’s authority through an independently sourced company contact. A matching domain alone is insufficient.</Text>
      {!entries.length && <Text>No pending or approved employers.</Text>}
      {entries.map(row => <View key={row.request_id} style={s.panel}>
        <Text selectable>{row.company} · {row.state}</Text>
        <Text selectable>{row.domain} · {row.work_email}</Text>
        {row.state === 'pending' ? <>
          {decision(row, 'approved', 'I verified authority. Approve')}
          {decision(row, 'rejected', 'Reject')}
        </> : decision(row, 'revoked', 'Revoke approval for')}
      </View>)}
      {confirm ? button('Cancel decision', () => setConfirm('')) : null}
    </> : <>
      {entries[0] && <Text>{entries[0].company} · {entries[0].state}</Text>}
      {entries[0]?.state === 'approved' && <ActivityComposer key={entries[0].request_id} employer={entries[0]}
        category="Jobs" city={props.city} onSignIn={() => setEntries(null)} onPublished={props.onPublished} />}
      {entries[0]?.state === 'rejected' && <Text>You can reapply after 24 hours.</Text>}
      {(!entries.length || entries[0].state === 'rejected') && <>
        <Text>Use a confirmed work account and complete your profile first. A platform administrator will see your account email and check your authority. Every vacancy still requires moderation.</Text>
        <Text>Legal organisation name</Text>
        <TextInput accessibilityLabel="Legal organisation name" style={s.field} maxLength={160} value={company} onChangeText={setCompany} />
        <Text>Work email domain</Text>
        <TextInput accessibilityLabel="Work email domain" style={s.field} autoCapitalize="none" autoCorrect={false} maxLength={253} value={domain} onChangeText={setDomain} />
        {button('Request employer verification', () => void run(() => supabase.rpc('request_employer_review',
          { p_company: company.trim(), p_domain: domain.trim().toLowerCase() })))}
      </>}
    </>)}
  </View>;
}


const s = StyleSheet.create({
  panel: { padding: 14, gap: 10, backgroundColor: '#f1f6fc', borderRadius: 12 },
  title: { color: '#143352', fontWeight: '700', fontSize: 17 },
  button: { minHeight: 46, justifyContent: 'center', padding: 12, borderRadius: 10, backgroundColor: '#143b64' },
  label: { color: '#fff', fontWeight: '600' },
  field: { minHeight: 46, padding: 10, backgroundColor: '#fff', borderColor: '#55687c', borderWidth: 1, borderRadius: 8 },
});
