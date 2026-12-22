import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { supabase } from '../backend/supabase';
import { useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';
import { notifyChanged } from '../backend/dataEvents';

// Listings closed while the account was suspended stay closed after reinstatement (R-15).
// The owner republishes each one deliberately; the server checks ownership, the record of the
// suspension, and sends jobs, trips and events back to moderator review.
type Row = { id: string; title: string; kind: string; city: string };
type Note = { key: MessageKey; title?: string; error?: boolean } | null;

const REVIEWED = new Set(['job', 'trip', 'event']);
const KINDS = ['housing', 'marketplace', 'job', 'trip', 'event'];

/** Maps the server's refusal to a message; anything unknown is a generic failure. */
export function republishErrorKey(message: string | undefined): MessageKey {
  if (message === 'This listing cannot be republished') return 'republish.refused';
  if (message === 'Your GISMATE account is suspended') return 'republish.suspended';
  return 'republish.failed';
}

export function SuspensionClosedListings({ userId, onCount }: { userId: string; onCount?: (n: number) => void }) {
  const { t } = useLanguage();
  const [rows, setRows] = useState<Row[]>([]);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  // U-06: tells the account page whether this belongs in "Needs your attention".
  useEffect(() => { onCount?.(rows.length + (failed ? 1 : 0) + (note ? 1 : 0)); }, [rows.length, failed, note, onCount]);

  const load = useCallback(async () => {
    setFailed(false);
    const ids = await supabase.rpc('my_republishable_listings');
    if (ids.error) { setFailed(true); return; }
    const list = ids.data ?? [];
    if (!list.length) { setRows([]); return; }
    const found = await supabase.from('listings').select('id,title,kind,city').in('id', list).eq('owner_id', userId).eq('status', 'closed').order('created_at', { ascending: false });
    if (found.error) { setFailed(true); return; }
    setRows((found.data ?? []) as Row[]);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  async function republish(row: Row) {
    setBusy(true); setNote(null);
    try {
      const { error } = await supabase.rpc('republish_listing_after_suspension', { p_listing: row.id });
      if (error) { setNote({ key: republishErrorKey(error.message), error: true }); return; }
      setRows(list => list.filter(r => r.id !== row.id));
      notifyChanged('listings');
      setNote({ key: REVIEWED.has(row.kind) ? 'republish.doneReview' : 'republish.doneVisible', title: row.title });
    } catch {
      setNote({ key: 'republish.failed', error: true });
    } finally { setBusy(false); setConfirming(null); }
  }

  if (failed) return (
    <View style={styles.card} testID="suspension-closed-listings">
      <Text accessibilityRole="alert" style={styles.error}>{t('republish.loadFailed')}</Text>
      <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.button}><Text style={styles.buttonText}>{t('republish.retry')}</Text></Pressable>
    </View>
  );
  if (!rows.length && !note) return null;
  return (
    <View style={styles.card} testID="suspension-closed-listings">
      <Text accessibilityRole="header" style={styles.title}>{t('republish.title')}</Text>
      {rows.length ? <Text style={styles.hint}>{t('republish.explain')}</Text> : null}
      {note ? <Text accessibilityRole={note.error ? 'alert' : undefined} accessibilityLiveRegion="polite" style={note.error ? styles.error : styles.status}>{t(note.key, { title: note.title ?? '' })}</Text> : null}
      {rows.map(row => (
        <View key={row.id} style={styles.item}>
          <Text style={styles.name}>{row.title}</Text>
          <Text style={styles.meta}>{[KINDS.includes(row.kind) ? t(`republish.kind.${row.kind}` as MessageKey) : row.kind, row.city].filter(Boolean).join(' · ')}</Text>
          {confirming === row.id ? <>
            <Text style={styles.hint}>{t(REVIEWED.has(row.kind) ? 'republish.confirmReview' : 'republish.confirmVisible', { title: row.title })}</Text>
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void republish(row)} style={[styles.button, busy && styles.disabled]}><Text style={styles.buttonText}>{t('republish.confirm')}</Text></Pressable>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => setConfirming(null)} style={[styles.button, styles.quiet, busy && styles.disabled]}><Text style={styles.buttonText}>{t('republish.cancel')}</Text></Pressable>
            </View>
          </> : (
            <Pressable accessibilityRole="button" accessibilityLabel={t('republish.buttonLabel', { title: row.title })} disabled={busy} onPress={() => { setNote(null); setConfirming(row.id); }} style={[styles.button, busy && styles.disabled]}>
              <Text style={styles.buttonText}>{t('republish.button')}</Text>
            </Pressable>
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#E9EAF1', padding: 16, gap: 10 },
  title: { fontSize: 18, fontWeight: '900', color: '#11162F' },
  hint: { fontSize: 13, color: '#4A5166', lineHeight: 19 },
  status: { fontSize: 13, color: '#0E6B45' },
  error: { fontSize: 13, color: '#A3123A' },
  item: { borderTopWidth: 1, borderTopColor: '#E9EAF1', paddingTop: 10, gap: 6 },
  name: { fontSize: 14, fontWeight: '800', color: '#11162F' },
  meta: { fontSize: 12, color: '#4A5166', fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  button: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 10, backgroundColor: '#EEE9FF', alignSelf: 'flex-start' },
  quiet: { backgroundColor: '#F2F3F7' },
  buttonText: { color: '#4325C9', fontWeight: '800', fontSize: 12 },
  disabled: { opacity: 0.55 },
});
