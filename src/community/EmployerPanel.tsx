import React, { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuth } from '../account/AuthProvider';
import { supabase } from '../backend/supabase';
import type { Database } from '../backend/database.types';
import { ActivityComposer } from './ActivityActions';
import { employerErrorNotice } from './employerNotice';
import { useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';

// employerErrorNotice (tested in Node, no React imports) returns fixed English sentences. Known ones map
// to catalogue keys here; anything else is the server's own validation sentence and is shown as sent.
const NOTICE_KEYS: Record<string, MessageKey> = {"This vacancy is not currently available.": "employer.n.vacancy", "Employer review is not open in this environment, or this account is not the platform administrator.": "employer.n.reviewClosed", "Employer registration is not open right now, or this account cannot use it yet. It needs a confirmed email and a completed profile.": "employer.n.registerClosed", "Could not reach GISMATE. Check your connection and try again.": "employer.n.offline", "Decision not saved. Refresh before retrying.": "employer.n.decisionNotSaved", "Request not sent. Refresh your status before retrying.": "employer.n.requestNotSent", "Could not confirm the latest status. Refresh before retrying.": "employer.n.unconfirmed", "Decision saved.": "employer.n.saved", "Request sent for independent review.": "employer.n.sent"};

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
  const { t } = useLanguage();
  return verified === key ? <Text style={s.title}>{t('employer.badge')}</Text> : null;
}

// U-15: list cards say whether a job is a verified employer vacancy or a community post. Each answer
// comes from the server's is_employer_job (approved, unrevoked employer, active approved listing the
// viewer may see); nothing on the card or listing row decides it. No answer (loading, error, signed
// out, app in background) shows neither label, and every answer is dropped on refresh, so a revoked
// employer's badge goes at the next check (at most 60 s, or when the app returns to the foreground).
export type JobSource = 'employer' | 'community';
const CHECK_BATCH = 6;
export function useJobSources(ids: string[], enabled: boolean): Record<string, JobSource> {
  const { session } = useAuth();
  const [sources, setSources] = useState<{ key: string; map: Record<string, JobSource> }>({ key: '', map: {} });
  const list = ids.join(',');
  const key = `${session?.user.id ?? ''}|${list}`;
  useEffect(() => {
    let generation = 0;
    async function refresh() {
      const check = ++generation;
      setSources({ key, map: {} });
      if (!enabled || !session || !list || AppState.currentState === 'background') return;
      const next: Record<string, JobSource> = {};
      const all = list.split(',');
      for (let i = 0; i < all.length; i += CHECK_BATCH) {
        await Promise.all(all.slice(i, i + CHECK_BATCH).map(async id => {
          try {
            const { data, error } = await supabase.rpc('is_employer_job', { p_listing: id });
            if (!error && typeof data === 'boolean') next[id] = data ? 'employer' : 'community';
          } catch { /* No label without a successful response. */ }
        }));
        if (check !== generation) return;
      }
      setSources({ key, map: next });
    }
    void refresh();
    const timer = setInterval(refresh, 60_000);
    const listener = AppState.addEventListener('change', refresh);
    return () => { generation++; clearInterval(timer); listener.remove(); };
  }, [key, enabled, list, session]);
  return sources.key === key ? sources.map : {};
}

export function JobSourceLabel({ source }: { source: JobSource | undefined }) {
  const { t } = useLanguage();
  if (!source) return null;
  return <Text style={source === 'employer' ? s.sourceEmployer : s.sourceCommunity}>
    {t(source === 'employer' ? 'employer.card.verified' : 'employer.card.community')}</Text>;
}

export function EmployerPanel(props: Props) {
  const { session } = useAuth();
  return session ? <AccountPanel key={session.user.id} {...props} /> : null;
}

function AccountPanel(props: Props) {
  const { t } = useLanguage();
  const state = (value: string) => ['pending', 'approved', 'rejected', 'revoked'].includes(value) ? t(`employer.state.${value}` as MessageKey) : value;
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [company, setCompany] = useState('');
  const [domain, setDomain] = useState('');
  const [notice, setNotice] = useState('');
  const shown = notice && NOTICE_KEYS[notice] ? t(NOTICE_KEYS[notice]) : notice;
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
  const decision = (row: Entry, action: 'approved'|'rejected'|'revoked', key: MessageKey) => {
    const id = row.request_id + action;
    const label = t(key, { company: row.company });
    return button(confirm === id ? t('employer.confirm', { action: label }) : label, () => {
      if (confirm !== id) { setConfirm(id); return; }
      void run(() => supabase.rpc('decide_employer', { p_request: row.request_id, p_action: action }));
    });
  };
  return <View style={s.panel}>
    <Text accessibilityRole="header" style={s.title}>{t(props.review ? 'employer.reviewTitle' : 'employer.hiringTitle')}</Text>
    {button(t(entries ? 'employer.refresh' : props.review ? 'employer.review' : 'employer.check'), () => void run())}
    {shown ? <Text accessibilityRole="alert">{shown}</Text> : null}
    {entries && (props.review ? <>
      <Text>{t('employer.reviewHint')}</Text>
      {!entries.length && <Text>{t('employer.none')}</Text>}
      {entries.map(row => <View key={row.request_id} style={s.panel}>
        <Text selectable>{row.company} · {state(row.state)}</Text>
        <Text selectable>{row.domain} · {row.work_email}</Text>
        {row.state === 'pending' ? <>
          {decision(row, 'approved', 'employer.approve')}
          {decision(row, 'rejected', 'employer.reject')}
        </> : decision(row, 'revoked', 'employer.revoke')}
      </View>)}
      {confirm ? button(t('employer.cancel'), () => setConfirm('')) : null}
    </> : <>
      {entries[0] && <Text>{entries[0].company} · {state(entries[0].state)}</Text>}
      {entries[0]?.state === 'approved' && <ActivityComposer key={entries[0].request_id} employer={entries[0]}
        category="Jobs" city={props.city} onSignIn={() => setEntries(null)} onPublished={props.onPublished} />}
      {entries[0]?.state === 'rejected' && <Text>{t('employer.reapply')}</Text>}
      {(!entries.length || entries[0].state === 'rejected') && <>
        <Text>{t('employer.intro')}</Text>
        <Text>{t('employer.company')}</Text>
        <TextInput accessibilityLabel={t('employer.company')} style={s.field} maxLength={160} value={company} onChangeText={setCompany} />
        <Text>{t('employer.domain')}</Text>
        <TextInput accessibilityLabel={t('employer.domain')} style={s.field} autoCapitalize="none" autoCorrect={false} maxLength={253} value={domain} onChangeText={setDomain} />
        {button(t('employer.request'), () => void run(() => supabase.rpc('request_employer_review',
          { p_company: company.trim(), p_domain: domain.trim().toLowerCase() })))}
      </>}
    </>)}
  </View>;
}


const s = StyleSheet.create({
  sourceEmployer: { alignSelf: 'flex-start', color: '#0B5D3B', backgroundColor: '#E3F4EA', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  sourceCommunity: { alignSelf: 'flex-start', color: '#3E4559', backgroundColor: '#EEF0F5', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  panel: { padding: 14, gap: 10, backgroundColor: '#f1f6fc', borderRadius: 12 },
  title: { color: '#143352', fontWeight: '700', fontSize: 17 },
  button: { minHeight: 46, justifyContent: 'center', padding: 12, borderRadius: 10, backgroundColor: '#143b64' },
  label: { color: '#fff', fontWeight: '600' },
  field: { minHeight: 46, padding: 10, backgroundColor: '#fff', borderColor: '#55687c', borderWidth: 1, borderRadius: 8 },
});
