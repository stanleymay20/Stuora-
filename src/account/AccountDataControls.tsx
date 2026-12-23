import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../backend/supabase';
import { invokeFunction, ServiceError } from '../backend/externalData';
import { forgetLocalAccountData } from './localAccountData';
import { accountState, mayHaveDeleted, mayStillRun, setDeletionNotice } from './deletionOutcome';
import { useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';

// The server requires this exact phrase (and re-checks the password). The screen asks for
// the phrase in the user's language and, once that matches, sends the server's phrase.
const PHRASE = 'DELETE MY ACCOUNT';

type Deletion = { filesRemoved: number; filesUncertain: boolean; accountDeleted: false };
const isDeletion = (v: unknown): v is Deletion => !!v && typeof v === 'object'
  && Number.isInteger((v as Deletion).filesRemoved) && (v as Deletion).filesRemoved >= 0
  && typeof (v as Deletion).filesUncertain === 'boolean' && (v as Deletion).accountDeleted === false;

// A failure never claims more than is known. The server's `deletion` record says how many
// files were confirmed removed and whether a failed remove makes that uncertain. Whether the
// account still exists is asked separately (deletionOutcome.ts) before this is shown. Older servers send only legacy texts: their
// "Files were removed …" is also sent when nothing was removed, so it is shown as uncertain.
function deletionIssue(error: unknown): MessageKey {
  if (!(error instanceof ServiceError)) return 'data.deleteFailed';
  const deletion = error.details.deletion;
  if (isDeletion(deletion)) {
    if (deletion.filesUncertain) return 'data.filesUncertain';
    if (deletion.filesRemoved > 0) return 'data.partialDeletion';
  }
  if (error.code === 'REAUTH_REQUIRED') {
    const missing = error.details.reason === 'missing' || (error.details.reason === undefined && error.message === 'Enter your password to confirm');
    return missing ? 'data.passwordRequired' : 'data.wrongPassword';
  }
  switch (error.code) {
    case 'ACCOUNT_DELETE_FAILED': return 'data.nothingRemoved';
    case 'AUTH':
      if (error.message === 'Files were removed but the account could not be deleted; retry') return 'data.filesUncertain';
      if (error.message === 'Invalid user session' || error.message === 'Authentication required') return 'data.invalidSession';
      return 'data.deleteFailed';
    case 'RATE_LIMIT': return 'data.deleteLimited';
    case 'STORAGE_LIMIT': return 'data.fileLimit';
    case 'STORAGE':
      if (isDeletion(deletion)) return deletion.filesRemoved === 0 && !deletion.filesUncertain ? 'data.listFailed' : 'data.filesUncertain';
      return error.message === 'Could not list stored files; nothing was deleted' ? 'data.listFailed' : 'data.filesUncertain';
    case 'CONFIRMATION': return 'data.phraseRequired';
    case 'QUOTA':
    case 'UNAVAILABLE': return 'data.unavailable';
    case 'NO_RESPONSE': return 'data.deletionUnknown';
    default: return 'data.deleteFailed';
  }
}

/**
 * GDPR Art. 15/20 export and Art. 17 erasure, both self-service.
 *
 * Account isolation (review of #154): the account page mounts this keyed by the signed-in user, so a
 * direct switch A -> B remounts it and drops A's password, phrase, open form and unresolved deletion
 * at once. An export started by A delivers nothing unless A still owns this screen AND the session
 * when the server answers; otherwise A's data is discarded (never downloaded or shared under B).
 */
export default function AccountDataControls({ userId }: { userId: string }) {
  const { t } = useLanguage();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  /** True only while the account that started an action still owns this screen and the session. */
  async function stillOwnedBy(owner: string) {
    if (!alive.current || !owner || owner !== userId) return false;
    try {
      const { data } = await supabase.auth.getSession();
      // Asked again after the wait: the switch may have happened while the session was being read (F161-01).
      return alive.current && data.session?.user.id === owner;
    } catch { return false; }
  }
  const localPhrase = t('data.phrase');
  const [exportState, setExportState] = useState<'idle' | 'busy' | 'done' | 'error' | 'limited'>('idle');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteIssue, setDeleteIssue] = useState<MessageKey | null>(null);
  // Set while nobody knows whether the deletion went through: the student can ask again without deleting again.
  const [unresolved, setUnresolved] = useState<{ userId: string; token: string } | null>(null);

  async function exportData() {
    const owner = userId;
    setExportState('busy');
    const { data, error } = await supabase.rpc('export_my_data');
    // The account changed while the server was preparing the export: discard it, deliver nothing.
    if (!(await stillOwnedBy(owner))) return;
    if (error) { setExportState(error.code === 'P0001' ? 'limited' : 'error'); return; }
    const text = JSON.stringify(data, null, 2);
    const name = `stuora-data-${new Date().toISOString().slice(0, 10)}.json`;
    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url; a.download = name; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        await Share.share({ title: name, message: text });
      }
      setExportState('done');
    } catch { setExportState('error'); }
  }

  function stay(state: 'exists' | 'unknown', who: { userId: string; token: string }) {
    const key = state === 'exists' ? 'data.stillExists' : 'data.deletionUnknown';
    setDeleteIssue(key); setUnresolved(who);
    // If the session ended meanwhile this screen is gone; the account page then carries the message.
    void supabase.auth.getSession().then(({ data }) => { if (!data.session) setDeletionNotice('data.deletionUnknown'); });
  }

  /** The account is confirmed gone: clean this device, and say so if that did not work. */
  async function leave(userId: string) {
    const cleaned = await forgetLocalAccountData(userId).then(() => true, () => false);
    let signedOut = true;
    try {
      // Another account may have signed in on this device meanwhile: never end its session.
      if ((await supabase.auth.getSession()).data.session?.user.id === userId) {
        await supabase.auth.signOut({ scope: 'local' });
        signedOut = (await supabase.auth.getSession()).data.session?.user.id !== userId;
      }
    } catch { signedOut = false; }
    setDeletionNotice(cleaned && signedOut ? 'data.deleted' : 'data.deletedDeviceLeft');
  }

  async function checkAgain() {
    if (!unresolved) return;
    setDeleteBusy(true);
    try {
      const state = await accountState(unresolved.token, unresolved.userId);
      if (state === 'gone') await leave(unresolved.userId); else stay(state, unresolved);
    } finally { setDeleteBusy(false); }
  }

  async function deleteAccount() {
    if (phrase.trim() !== localPhrase) { setDeleteIssue('data.phraseRequired'); return; }
    if (!password) { setDeleteIssue('data.passwordRequired'); return; }
    setDeleteBusy(true); setDeleteIssue(null); setUnresolved(null); setDeletionNotice(null);
    let who: { userId: string; token: string } | null = null;
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) { setDeleteIssue('data.invalidSession'); return; }
      who = { userId: session.user.id, token: session.access_token };
      // The server re-checks the password itself; a token alone is never enough.
      const result = await invokeFunction<{ ok?: unknown }>('delete-account', { confirmation: PHRASE, password });
      // Only an explicit success counts; anything else must not sign out as if deleted.
      if (!result || result.ok !== true) throw new ServiceError('UNAVAILABLE', 'Unexpected response');
      await leave(who.userId);
    } catch (error) {
      if (!who || !mayHaveDeleted(error)) { setDeleteIssue(deletionIssue(error)); return; }
      const state = await accountState(who.token, who.userId);
      if (state === 'gone') { await leave(who.userId); return; }
      if (state === 'exists' && !mayStillRun(error)) { setDeleteIssue(deletionIssue(error)); return; }
      stay(state, who);
    } finally { setDeleteBusy(false); setPassword(''); }
  }

  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={styles.heading}>{t('data.heading')}</Text>
      <Pressable accessibilityRole="button" disabled={exportState === 'busy'} onPress={() => void exportData()} style={styles.secondary}>
        <Text style={styles.secondaryText}>{t(exportState === 'busy' ? 'data.preparing' : 'data.download')}</Text>
      </Pressable>
      {exportState === 'done' ? <Text accessibilityLiveRegion="polite" style={styles.ok}>{t('data.ready')}</Text> : null}
      {exportState === 'limited' ? <Text accessibilityRole="alert" style={styles.error}>{t('data.limited')}</Text> : null}
      {exportState === 'error' ? <Text accessibilityRole="alert" style={styles.error}>{t('data.failed')}</Text> : null}
      {!deleteOpen ? (
        <Pressable accessibilityRole="button" onPress={() => setDeleteOpen(true)} style={styles.dangerOutline}>
          <Text style={styles.dangerText}>{t('data.delete')}</Text>
        </Pressable>
      ) : (
        <View style={styles.deleteBox} testID="delete-account-form">
          <Text style={styles.body}>{t('data.deleteWarning')}</Text>
          <Text style={styles.label}>{t('account.password')}</Text>
          <TextInput accessibilityLabel={t('data.passwordLabel')} secureTextEntry autoComplete="current-password" value={password} onChangeText={setPassword} editable={!deleteBusy} style={styles.input} />
          <Text style={styles.label}>{t('data.typePhrase', { phrase: localPhrase })}</Text>
          <TextInput accessibilityLabel={t('data.phraseLabel')} autoCapitalize="characters" autoCorrect={false} value={phrase} onChangeText={setPhrase} editable={!deleteBusy} style={styles.input} />
          {deleteIssue ? <Text accessibilityRole="alert" style={styles.error}>{t(deleteIssue, { phrase: localPhrase })}</Text> : null}
          {unresolved ? <Pressable accessibilityRole="button" disabled={deleteBusy} onPress={() => void checkAgain()} style={styles.secondary}>
            <Text style={styles.secondaryText}>{t('data.checkAgain')}</Text>
          </Pressable> : null}
          <View style={styles.row}>
            <Pressable accessibilityRole="button" disabled={deleteBusy} onPress={() => { setDeleteOpen(false); setPhrase(''); setPassword(''); setDeleteIssue(null); setUnresolved(null); }} style={styles.secondary}>
              <Text style={styles.secondaryText}>{t('data.cancel')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={deleteBusy} onPress={() => void deleteAccount()} style={styles.danger}>
              <Text style={styles.dangerSolidText}>{t(deleteBusy ? 'data.deleting' : 'data.confirmDelete')}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10, borderTopWidth: 1, borderTopColor: '#E9EAF1', paddingTop: 14 },
  heading: { fontSize: 16, fontWeight: '900', color: '#11162F' },
  body: { fontSize: 13, color: '#3D4459', lineHeight: 19 },
  label: { color: '#11162F', fontWeight: '700' },
  input: { backgroundColor: '#F7F7FB', borderColor: '#E9EAF1', borderWidth: 1, borderRadius: 12, padding: 14, color: '#11162F', fontSize: 16 },
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  secondary: { minHeight: 46, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#EEE9FF', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  secondaryText: { color: '#4325C9', fontWeight: '800' },
  dangerOutline: { minHeight: 46, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: '#E7B3C1', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  dangerText: { color: '#8A1C3A', fontWeight: '800' },
  danger: { minHeight: 46, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#A3123A', alignItems: 'center', justifyContent: 'center' },
  dangerSolidText: { color: '#FFFFFF', fontWeight: '800' },
  deleteBox: { gap: 8, padding: 14, borderRadius: 14, backgroundColor: '#FFF6F8', borderWidth: 1, borderColor: '#F2CCD6' },
  ok: { color: '#0E6B45' },
  error: { color: '#A3123A' },
});
