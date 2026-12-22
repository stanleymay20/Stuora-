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

// U-15 (corrected after review): a list card shows "Verified employer" only when the server's
// is_employer_job answers true for the viewer. is_employer_job is a verification predicate, not
// provenance: false can mean revoked, feature off, pending, inactive, invisible or signed out, so a
// false answer, an error or no answer shows no label at all. Nothing on the listing row is read.
// Bounds: only the first CHECK_LIMIT cards are checked (later pages show no label), at most
// CHECK_BATCH requests at a time, each aborted after CHECK_TIMEOUT_MS, never two refreshes at once
// (a new one cancels the old), the next one CHECK_INTERVAL_MS after the previous finished, and no
// request is started while the app is not active. Labels are hidden while not active and on
// account change, and re-checked on return. No freshness guarantee on slow networks.
// When a card that was verified stops being verified, onVerificationLost lets the list re-query.
export const CHECK_LIMIT = 24;
export const CHECK_BATCH = 6;
export const CHECK_TIMEOUT_MS = 8_000;
export const CHECK_INTERVAL_MS = 60_000;
export function useVerifiedEmployerJobs(ids: string[], enabled: boolean, onVerificationLost?: () => void): { verified: Set<string>; community: Set<string> } {
  const { session } = useAuth();
  const [state, setState] = useState<{ key: string; verified: Set<string>; community: Set<string> }>({ key: '', verified: new Set(), community: new Set() });
  const list = ids.slice(0, CHECK_LIMIT).join(',');
  const user = session?.user.id ?? '';
  const key = `${user}|${list}`;
  const lost = useRef(onVerificationLost);
  lost.current = onVerificationLost;
  // The last COMPLETE answer, per user, kept across restarts of the effect below (CI 22 Dec: a restart
  // for the same user forgot it, so a revocation hid the label without re-querying the list). A different
  // user never inherits it.
  const remembered = useRef<{ user: string; ids: Set<string> }>({ user: '', ids: new Set() });
  useEffect(() => {
    // Keyed by USER id, not the session object: a token refresh (new session object, same user) must
    // not restart this and forget the last confirmed answer, or a revocation seen right after a refresh
    // would hide the label without re-querying the list.
    setState({ key, verified: new Set(), community: new Set() });
    if (!enabled || !user || !list) return;
    // Review of #145 (08:27): every lifecycle change starts a new generation. A refresh belongs to
    // one generation; it starts no further batch and publishes nothing once that generation is over.
    let generation = 0;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controllers = new Set<AbortController>();
    const active = () => AppState.currentState === 'active';
    const current = (g: number) => alive && g === generation && active();
    const stop = () => {
      generation++;
      clearTimeout(timer);
      controllers.forEach(c => c.abort());
      controllers.clear();
    };
    async function check(id: string, g: number): Promise<boolean> {
      const ac = new AbortController();
      controllers.add(ac);
      const limit = setTimeout(() => ac.abort(), CHECK_TIMEOUT_MS);
      try {
        const { data, error } = await supabase.rpc('is_employer_job', { p_listing: id }).abortSignal(ac.signal);
        return current(g) && !error && data === true;
      } catch { return false; } finally { clearTimeout(limit); controllers.delete(ac); }
    }
    // Batched provenance (#151): ONE request for all checked cards. Only when the server does not have
    // job_sources yet (migration not applied) does it fall back to the per-card verification below.
    // Any other failure shows no labels and does not fan out into per-card requests.
    async function batched(all: string[], g: number): Promise<{ verified: Set<string>; community: Set<string> } | 'missing' | null> {
      const ac = new AbortController();
      controllers.add(ac);
      const limit = setTimeout(() => ac.abort(), CHECK_TIMEOUT_MS);
      try {
        const { data, error } = await supabase.rpc('job_sources', { p_listings: all }).abortSignal(ac.signal);
        // Review of #157 (15:09): ONLY PostgREST's exact "function not found" code means the migration
        // is absent. Any other error, whatever its message says, shows no labels and starts no fan-out.
        if (error) return error.code === 'PGRST202' ? 'missing' : null;
        if (!current(g) || !Array.isArray(data)) return null;
        const verified = new Set<string>(), community = new Set<string>();
        const asked = new Set(all);
        for (const row of data) {
          if (!row || typeof row.listing_id !== 'string' || !asked.has(row.listing_id)) continue;
          if (row.source === 'employer') verified.add(row.listing_id);
          else if (row.source === 'community') community.add(row.listing_id);
        }
        return { verified, community };
      } catch { return null; } finally { clearTimeout(limit); controllers.delete(ac); }
    }
    async function refresh() {
      stop();
      const g = generation;
      if (!current(g)) return;
      const all = list.split(',');
      let verified = new Set<string>();
      let community = new Set<string>();
      // Only a server answer starts (or clears) the window; a refresh that merely used the cached
      // answer must not extend it, or the client would never ask job_sources again.
      const cached = batchKnownMissing();
      const answer = cached ? 'missing' : await batched(all, g);
      if (!current(g)) return;
      if (!cached && answer === 'missing') rememberBatchMissing();
      else if (answer && answer !== 'missing') batchMissingUntil = 0;
      if (answer && answer !== 'missing') { verified = answer.verified; community = answer.community; }
      else if (answer === 'missing') for (let i = 0; i < all.length; i += CHECK_BATCH) {
        if (!current(g)) return;          // never start another batch for an old or inactive generation
        const part = all.slice(i, i + CHECK_BATCH);
        const answers = await Promise.all(part.map(id => check(id, g)));
        part.forEach((id, n) => { if (answers[n]) verified.add(id); });
      }
      if (!current(g)) return;            // a background, account change or newer refresh won
      // Kept apart from what is shown, so a loss is still noticed after the labels were hidden (app in
      // the background, or a restart). Only cards still listed count, so a re-query cannot loop.
      const prior = remembered.current.user === user ? remembered.current.ids : new Set<string>();
      const listed = new Set(all);
      const dropped = [...prior].some(id => listed.has(id) && !verified.has(id));
      remembered.current = { user, ids: verified };
      setState({ key, verified, community });
      if (dropped) lost.current?.();
      timer = setTimeout(() => { void refresh(); }, CHECK_INTERVAL_MS);
    }
    void refresh();
    let wasActive = active();
    const listener = AppState.addEventListener('change', next => {
      // Only a real transition counts: a repeated 'active' must not restart a refresh in flight.
      const isActive = next === 'active';
      if (isActive === wasActive) return;
      wasActive = isActive;
      // Not active: stop, and hide the labels (they would be stale on return). Active: check again.
      stop();
      setState({ key, verified: new Set(), community: new Set() });
      if (next === 'active') void refresh();
    });
    return () => { alive = false; stop(); listener.remove(); };
  }, [key, enabled, list, user]);
  return state.key === key ? state : EMPTY;
}
const EMPTY = { key: '', verified: new Set<string>(), community: new Set<string>() };
/**
 * Bounded negative cache (review of #157, 15:09). After the server answers PGRST202 for job_sources
 * (migration not applied), the per-card fallback is used for BATCH_REPROBE_MS only; the next refresh
 * after that asks job_sources again, so a client that is already open adopts the batched RPC on its
 * own once the migration is applied, without a reload. A successful batched answer clears the cache.
 */
export const BATCH_REPROBE_MS = 5 * 60_000;
let batchMissingUntil = 0;
function batchKnownMissing() { return Date.now() < batchMissingUntil; }
function rememberBatchMissing() { batchMissingUntil = Date.now() + BATCH_REPROBE_MS; }

export function VerifiedEmployerLabel({ verified, community = false }: { verified: boolean; community?: boolean }) {
  const { t } = useLanguage();
  // 'Community post' only from the server's affirmative provenance (job_sources 'community'), never
  // inferred from a false or missing verification.
  if (verified) return <Text style={s.sourceEmployer}>{t('employer.card.verified')}</Text>;
  return community ? <Text style={s.sourceCommunity}>{t('employer.card.community')}</Text> : null;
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
  sourceCommunity: { alignSelf: 'flex-start', color: '#3E4559', backgroundColor: '#EEF0F5', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  sourceEmployer: { alignSelf: 'flex-start', color: '#0B5D3B', backgroundColor: '#E3F4EA', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  panel: { padding: 14, gap: 10, backgroundColor: '#f1f6fc', borderRadius: 12 },
  title: { color: '#143352', fontWeight: '700', fontSize: 17 },
  button: { minHeight: 46, justifyContent: 'center', padding: 12, borderRadius: 10, backgroundColor: '#143b64' },
  label: { color: '#fff', fontWeight: '600' },
  field: { minHeight: 46, padding: 10, backgroundColor: '#fff', borderColor: '#55687c', borderWidth: 1, borderRadius: 8 },
});
