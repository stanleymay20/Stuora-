import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../backend/supabase';
import type { Database } from '../backend/database.types';
import { modalAnimation } from '../ui/modalAnimation';
import { useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';

type Reason = Database['public']['Enums']['report_reason'];
export type ReportTarget = 'listing' | 'group_message' | 'message' | 'user';
const reasons: Reason[] = ['fraud', 'harassment', 'unsafe', 'prohibited', 'spam', 'other'];
// Visible text per target. The accessible name of a full-size button IS its visible text;
// a compact button says "Report" and is named "Report this message" (WCAG 2.5.3: the
// visible label is part of the name).
const visibleLabel: Record<ReportTarget, MessageKey> = {
  listing: 'report.listing', user: 'report.user', message: 'report.short', group_message: 'report.short',
};

/** Reports content through report_content; the reported student never learns who reported. */
export default function ReportButton({ kind, targetId, compact = false }: {
  kind: ReportTarget; targetId: string; compact?: boolean;
}) {
  const { t } = useLanguage();
  const label = t(compact ? 'report.short' : visibleLabel[kind]);
  const name = compact ? t(`report.a11y.${kind}` as MessageKey) : label;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; key: MessageKey } | null>(null);
  const close = () => { setOpen(false); setReason(null); setDetails(''); setStatus(null); };
  const submit = async () => {
    if (!reason || busy) return;
    setBusy(true); setStatus(null);
    const { error } = await supabase.rpc('report_content', {
      p_target_kind: kind, p_target_id: targetId, p_reason: reason, p_details: details.trim().slice(0, 1000),
    });
    setBusy(false);
    if (error) {
      setStatus({ ok: false, key: error.code === 'P0001' ? 'report.rateLimited'
        : error.code === '23505' ? 'report.duplicate'
        : error.code === '42501' && /suspended/i.test(error.message ?? '') ? 'report.suspended'
        : 'report.failed' });
      return;
    }
    setStatus({ ok: true, key: 'report.sent' });
  };
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={name}
        onPress={() => setOpen(true)} style={({ pressed }) => [compact ? styles.compact : styles.trigger, pressed && styles.pressed]}>
        <Text style={styles.triggerText}>{label}</Text>
      </Pressable>
      <Modal aria-label={t('report.title')} visible={open} transparent animationType={modalAnimation('fade')} onRequestClose={close}>
        <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.card} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={styles.title}>{t('report.title')}</Text>
            {status?.ok ? <Text accessibilityRole="alert" style={styles.ok}>{t(status.key)}</Text> : (
              <>
                <Text style={styles.hint}>{t('report.hint')}</Text>
                <View style={styles.reasons}>
                  {reasons.map(r => (
                    <Pressable key={r} accessibilityRole="radio" accessibilityState={{ checked: reason === r }} aria-checked={reason === r}
                      onPress={() => setReason(r)} style={[styles.reason, reason === r && styles.reasonActive]}>
                      <Text style={[styles.reasonText, reason === r && styles.reasonTextActive]}>{t(`report.reason.${r}` as MessageKey)}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput accessibilityLabel={t('report.detailsLabel')} value={details} onChangeText={setDetails}
                  maxLength={1000} multiline placeholder={t('report.details')} placeholderTextColor="#6B7287" style={styles.input} />
                {status ? <Text accessibilityRole="alert" style={styles.error}>{t(status.key)}</Text> : null}
              </>
            )}
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" onPress={close} style={styles.secondary}>
                <Text style={styles.secondaryText}>{t(status?.ok ? 'report.close' : 'report.cancel')}</Text>
              </Pressable>
              {!status?.ok ? (
                <Pressable accessibilityRole="button" accessibilityState={{ disabled: !reason || busy }} disabled={!reason || busy}
                  onPress={() => void submit()} style={[styles.primary, (!reason || busy) && styles.disabled]}>
                  <Text style={styles.primaryText}>{t(busy ? 'report.sending' : 'report.send')}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { minHeight: 44, paddingHorizontal: 4, justifyContent: 'center', alignSelf: 'flex-start' },
  compact: { minHeight: 44, minWidth: 44, paddingHorizontal: 6, justifyContent: 'center' },
  triggerText: { color: '#8A1C3A', fontWeight: '800', fontSize: 14 },
  pressed: { opacity: 0.7 },
  backdrop: { flex: 1, backgroundColor: 'rgba(17,22,47,0.4)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 440, backgroundColor: '#FFFFFF', borderRadius: 20, padding: 20, gap: 12 },
  title: { fontSize: 20, fontWeight: '900', color: '#11162F' },
  hint: { fontSize: 13, color: '#4A5166', lineHeight: 19 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reason: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#D8DAE5' },
  reasonActive: { backgroundColor: '#EEE9FF', borderColor: '#5635E7' },
  reasonText: { fontSize: 13, color: '#3D4459', fontWeight: '700' },
  reasonTextActive: { color: '#4325C9' },
  input: { minHeight: 80, borderWidth: 1, borderColor: '#D8DAE5', borderRadius: 12, padding: 12, fontSize: 14, color: '#11162F', textAlignVertical: 'top' },
  error: { color: '#A3123A', fontSize: 13 },
  ok: { color: '#0E6B45', fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  secondary: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 11, backgroundColor: '#EEE9FF' },
  secondaryText: { color: '#4325C9', fontWeight: '800' },
  primary: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 11, backgroundColor: '#5635E7' },
  primaryText: { color: '#FFFFFF', fontWeight: '800' },
  disabled: { opacity: 0.45 },
});
