import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../backend/supabase';
import type { Database } from '../backend/database.types';
import { localeTag, translateKnown, useLanguage } from '../i18n/LanguageProvider';
import { noticeText } from './noticeText';
import type { MessageKey } from '../i18n/messages';

/** A status line: a catalogue key, or short server text shown as sent. */
type Note = { key: MessageKey } | { raw: string } | null;

type Item = Database['public']['Functions']['moderation_queue']['Returns'][number];
type Activity = Database['public']['Functions']['list_pending_student_activities']['Returns'][number];
type Notice = Database['public']['Tables']['moderation_notices']['Row'];
type Action = 'dismiss' | 'remove_content' | 'suspend_user';
const ACTIONS: Action[] = ['dismiss', 'remove_content', 'suspend_user'];

/** Moderator-only queue. The server refuses every call from non-moderators. */
export function ModerationQueue() {
  const { t, language } = useLanguage();
  const [items, setItems] = useState<Item[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<Note>(null);
  const shown = !message ? '' : 'raw' in message ? translateKnown(language, message.raw) : t(message.key);
  const [saving, setSaving] = useState<string | null>(null);
  // State updates render asynchronously. This ref closes the same-tick window
  // in which two rapid presses can otherwise submit the same decision twice.
  const decisionLock = React.useRef(false);
  const load = useCallback(async () => {
    setState('loading');
    const { data, error } = await supabase.rpc('moderation_queue', { p_status: 'open', p_limit: 50 });
    if (error) { setState('error'); return; }
    setItems(data ?? []); setState('ready');
  }, []);
  useEffect(() => { void load(); }, [load]);
  const decide = async (item: Item, action: Action) => {
    if (decisionLock.current) return;
    const reason = (reasons[item.id] ?? '').trim();
    if (reason.length < 10) { setMessage({ key: 'mod.reasonShort' }); return; }
    decisionLock.current = true; // synchronous, before the first await or render
    setSaving(item.id);
    try {
      const { error } = await supabase.rpc('moderate_report', { p_report: item.id, p_action: action, p_reason: reason });
      if (error) { setMessage(error.message.length < 160 ? { raw: error.message } : { key: 'mod.saveFailed' }); return; }
      setMessage({ key: `mod.recorded.${action}` as MessageKey });
      setItems(current => current.filter(i => i.id !== item.id));
    } catch {
      setMessage({ key: 'mod.saveRetry' });
    } finally {
      decisionLock.current = false;
      setSaving(null);
    }
  };
  const reasonLabel = (code: string) => ['fraud', 'harassment', 'unsafe', 'prohibited', 'spam', 'other'].includes(code) ? t(`report.reason.${code}` as MessageKey) : code;
  const kindLabel = (kind: string) => ['listing', 'group_message', 'message', 'user'].includes(kind) ? t(`mod.kind.${kind}` as MessageKey) : kind.replace('_', ' ');
  return (
    <View style={styles.card} testID="moderation-queue">
      <Text accessibilityRole="header" style={styles.title}>{t('mod.title')}</Text>
      <Text style={styles.hint}>{t('mod.hint')}</Text>
      {shown ? <Text accessibilityRole="alert" style={styles.status}>{shown}</Text> : null}
      {state === 'loading' ? <Text style={styles.hint}>{t('mod.loading')}</Text> : null}
      {state === 'error' ? <Text style={styles.error}>{t('mod.loadFailed')}</Text> : null}
      {state === 'ready' && !items.length ? <Text style={styles.hint}>{t('mod.none')}</Text> : null}
      {items.map(item => (
        <View key={item.id} style={styles.item}>
          <Text style={styles.meta}>{kindLabel(item.target_kind)} · {reasonLabel(item.reason)} · {new Date(item.created_at).toLocaleString(localeTag(language))} · {t('mod.earlier', { n: item.prior_reports })}</Text>
          {item.content_snapshot ? <Text style={styles.snapshot} selectable>{item.content_snapshot}</Text> : null}
          {item.details ? <Text style={styles.details}>{t('mod.reporterNote', { note: item.details })}</Text> : null}
          <TextInput accessibilityLabel={t('mod.reasonLabel')} value={reasons[item.id] ?? ''} maxLength={1000}
            onChangeText={text => setReasons(r => ({ ...r, [item.id]: text }))}
            placeholder={t('mod.reasonPlaceholder')} placeholderTextColor="#6B7287" style={styles.input} />
          <View style={styles.actions}>
            {ACTIONS.filter(a => !(a === 'remove_content' && item.target_kind === 'user')).map(action => (
              <Pressable key={action} accessibilityRole="button" disabled={saving !== null}
                accessibilityState={{ disabled: saving !== null, busy: saving === item.id }}
                onPress={() => void decide(item, action)}
                style={[styles.button, action === 'suspend_user' && styles.danger, saving !== null && styles.disabled]}>
                <Text style={[styles.buttonText, action === 'suspend_user' && styles.dangerText]}>{t(`mod.action.${action}` as MessageKey)}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.button}><Text style={styles.buttonText}>{t('mod.refresh')}</Text></Pressable>
    </View>
  );
}

const KIND_LABEL: Record<string, MessageKey> = { job: 'mod.kindJob', trip: 'mod.kindTrip', event: 'mod.kindEvent' };
const FIELDS = ['company_name', 'compensation_text', 'workplace_mode', 'destination', 'venue_name', 'starts_at', 'ends_at', 'capacity'] as const;
// Shown for review only; the student never sees moderator identities. Values are the student's own words.
function detailLines(details: Activity['details'], t: (key: MessageKey) => string, locale: string): string[] {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return [];
  const d = details as Record<string, unknown>;
  return FIELDS.filter(key => d[key] !== null && d[key] !== undefined && d[key] !== '')
    .map(key => `${t(`mod.field.${key}`)}: ${key.endsWith('_at') ? new Date(String(d[key])).toLocaleString(locale) : String(d[key])}`);
}

/**
 * Moderator-only review of student Jobs, Trips and Events. Nothing a student
 * submits is published until a moderator approves it here; the server refuses
 * every call from non-moderators and from a moderator reviewing their own post.
 */
export function ActivityReviewQueue() {
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const [items, setItems] = useState<Activity[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<Note>(null);
  const shown = !message ? '' : 'raw' in message ? translateKnown(language, message.raw) : t(message.key);
  const [saving, setSaving] = useState<string | null>(null);
  // State updates render asynchronously. This ref closes the same-tick window
  // in which two rapid presses can otherwise submit the same decision twice.
  const decisionLock = React.useRef(false);
  const load = useCallback(async () => {
    setState('loading');
    const { data, error } = await supabase.rpc('list_pending_student_activities');
    if (error) { setState('error'); return; }
    setItems(data ?? []); setState('ready');
  }, []);
  useEffect(() => { void load(); }, [load]);
  const decide = async (item: Activity, decision: 'approve' | 'reject') => {
    if (decisionLock.current) return;
    const reason = (reasons[item.id] ?? '').trim();
    if (reason.length < 10) { setMessage({ key: 'mod.reasonShort' }); return; }
    decisionLock.current = true; // synchronous, before the first await or render
    setSaving(item.id);
    try {
      const { error } = await supabase.rpc('review_student_activity', { p_listing: item.id, p_decision: decision, p_reason: reason });
      if (error) { setMessage(error.message.length < 160 ? { raw: error.message } : { key: 'mod.saveFailed' }); return; }
      setMessage({ key: decision === 'approve' ? 'mod.approved' : 'mod.rejected' });
      setItems(current => current.filter(i => i.id !== item.id));
    } catch {
      setMessage({ key: 'mod.saveRetry' });
    } finally {
      decisionLock.current = false;
      setSaving(null);
    }
  };
  return (
    <View style={styles.card} testID="activity-review-queue">
      <Text accessibilityRole="header" style={styles.title}>{t('mod.activityTitle')}</Text>
      <Text style={styles.hint}>{t('mod.activityHint')}</Text>
      {shown ? <Text accessibilityRole="alert" style={styles.status}>{shown}</Text> : null}
      {state === 'loading' ? <Text style={styles.hint}>{t('mod.activityLoading')}</Text> : null}
      {state === 'error' ? <Text style={styles.error}>{t('mod.activityFailed')}</Text> : null}
      {state === 'ready' && !items.length ? <Text style={styles.hint}>{t('mod.activityNone')}</Text> : null}
      {items.map(item => (
        <View key={item.id} style={styles.item}>
          <Text style={styles.meta}>{KIND_LABEL[item.kind] ? t(KIND_LABEL[item.kind]) : item.kind} · {item.city} · {t('mod.submitted', { date: new Date(item.created_at).toLocaleString(locale) })}</Text>
          <Text style={styles.snapshot} selectable>{item.title}{item.description ? `\n\n${item.description}` : ''}</Text>
          {detailLines(item.details, t, locale).map(line => <Text key={line} style={styles.details}>{line}</Text>)}
          <TextInput accessibilityLabel={t('mod.reasonOn', { title: item.title })} value={reasons[item.id] ?? ''} maxLength={1000}
            onChangeText={text => setReasons(r => ({ ...r, [item.id]: text }))}
            placeholder={t('mod.reasonPlaceholder')} placeholderTextColor="#6B7287" style={styles.input} />
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('mod.approveItem', { title: item.title })} disabled={saving !== null}
              accessibilityState={{ disabled: saving !== null, busy: saving === item.id }}
              onPress={() => void decide(item, 'approve')} style={[styles.button, saving !== null && styles.disabled]}>
              <Text style={styles.buttonText}>{t('mod.approve')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('mod.rejectItem', { title: item.title })} disabled={saving !== null}
              accessibilityState={{ disabled: saving !== null, busy: saving === item.id }}
              onPress={() => void decide(item, 'reject')} style={[styles.button, styles.danger, saving !== null && styles.disabled]}>
              <Text style={[styles.buttonText, styles.dangerText]}>{t('mod.reject')}</Text>
            </Pressable>
          </View>
        </View>
      ))}
      <Pressable accessibilityRole="button" accessibilityLabel={t('mod.refreshSubmissions')} onPress={() => void load()} style={styles.button}><Text style={styles.buttonText}>{t('mod.refresh')}</Text></Pressable>
    </View>
  );
}

/** The signed-in student's moderation notices (outcomes of reports, removals, suspensions). */
export function ModerationNotices({ userId, onCount }: { userId: string; onCount?: (n: number) => void }) {
  const { t, language } = useLanguage();
  const [notices, setNotices] = useState<Notice[]>([]);
  const [showEarlier, setShowEarlier] = useState(false);
  useEffect(() => {
    let alive = true;
    setNotices([]); setShowEarlier(false);
    void supabase.from('moderation_notices').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(20)
      .then(({ data }) => { if (alive && data) setNotices(data); });
    return () => { alive = false; };
  }, [userId]);
  const unread = notices.filter(n => !n.read_at), earlier = notices.filter(n => n.read_at);
  // U-06: only unread notices need attention; read ones stay available but folded away.
  useEffect(() => { onCount?.(unread.length); }, [unread.length, onCount]);
  const markRead = async (id: string) => {
    const readAt = new Date().toISOString();
    const { error } = await supabase.from('moderation_notices').update({ read_at: readAt }).eq('id', id);
    if (!error) setNotices(list => list.map(n => n.id === id ? { ...n, read_at: readAt } : n));
  };
  if (!notices.length) return null;
  const item = (n: Notice) => (
    <View key={n.id} style={[styles.item, !n.read_at && styles.unread]}>
      <Text style={styles.meta}>{new Date(n.created_at).toLocaleString(localeTag(language))}</Text>
      <Text style={styles.details}>{noticeText(n.message, language)}</Text>
      {!n.read_at ? (
        <Pressable accessibilityRole="button" onPress={() => void markRead(n.id)} style={styles.button}><Text style={styles.buttonText}>{t('mod.markRead')}</Text></Pressable>
      ) : null}
    </View>
  );
  return (
    <View style={styles.card} testID="moderation-notices">
      <Text accessibilityRole="header" style={styles.title}>{t('mod.noticesTitle')}</Text>
      {unread.map(item)}
      {earlier.length ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: showEarlier }} onPress={() => setShowEarlier(v => !v)} style={styles.button}>
        <Text style={styles.buttonText}>{t(showEarlier ? 'mod.hideEarlier' : 'mod.showEarlier', { n: earlier.length })}</Text>
      </Pressable> : null}
      {showEarlier ? earlier.map(item) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#E9EAF1', padding: 16, gap: 10 },
  title: { fontSize: 18, fontWeight: '900', color: '#11162F' },
  hint: { fontSize: 13, color: '#4A5166' },
  status: { fontSize: 13, color: '#0E6B45' },
  error: { fontSize: 13, color: '#A3123A' },
  item: { borderTopWidth: 1, borderTopColor: '#E9EAF1', paddingTop: 10, gap: 6 },
  unread: { borderLeftWidth: 3, borderLeftColor: '#5635E7', paddingLeft: 8 },
  meta: { fontSize: 12, color: '#4A5166', fontWeight: '700' },
  snapshot: { fontSize: 13, color: '#11162F', backgroundColor: '#F6F6FA', padding: 10, borderRadius: 10 },
  details: { fontSize: 13, color: '#3D4459', lineHeight: 19 },
  input: { minHeight: 44, borderWidth: 1, borderColor: '#D8DAE5', borderRadius: 10, paddingHorizontal: 10, fontSize: 13, color: '#11162F' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  button: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 10, backgroundColor: '#EEE9FF', alignSelf: 'flex-start' },
  buttonText: { color: '#4325C9', fontWeight: '800', fontSize: 12 },
  danger: { backgroundColor: '#FCE8EE' },
  dangerText: { color: '#8A1C3A' },
  disabled: { opacity: 0.55 },
});
