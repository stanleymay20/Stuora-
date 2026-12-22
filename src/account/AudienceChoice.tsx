import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../i18n/LanguageProvider';

export type Audience = 'members' | 'verified_students';

/**
 * "Who can see this" for new content. Shown only to verified students; the
 * server refuses the student-only audience from anyone else
 * (private.guard_content_audience), so hiding it is a convenience, not the guard.
 */
export function AudienceChoice({ value, onChange, disabled, verifiedStudent }: {
  value: Audience; onChange: (a: Audience) => void; disabled?: boolean; verifiedStudent: boolean;
}) {
  const { t } = useLanguage();
  if (!verifiedStudent) return null;
  const options: { v: Audience; label: string; hint: string }[] = [
    { v: 'members', label: t('audience.members'), hint: t('audience.membersHint') },
    { v: 'verified_students', label: t('audience.verified'), hint: t('audience.verifiedHint') },
  ];
  return (
    <View style={styles.wrap} testID="audience-choice">
      <Text style={styles.label}>{t('audience.who')}</Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('audience.who')} style={styles.row}>
        {options.map(o => (
          <Pressable key={o.v} accessibilityRole="radio" accessibilityState={{ checked: value === o.v, disabled }} aria-checked={value === o.v}
            accessibilityHint={o.hint} disabled={disabled} onPress={() => onChange(o.v)}
            style={[styles.chip, value === o.v && styles.on]}>
            <Text style={[styles.chipText, value === o.v && styles.onText]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Marks content limited to verified students (only verified students and the author see it). */
export function StudentOnlyBadge({ audience }: { audience?: string | null }) {
  const { t } = useLanguage();
  if (audience !== 'verified_students') return null;
  return <Text style={styles.badge} testID="student-only-badge" accessibilityLabel={t('audience.badgeLabel')}>{t('audience.verified')}</Text>;
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  label: { fontSize: 13, fontWeight: '800', color: '#11162F' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#D8DAE5' },
  on: { backgroundColor: '#11162F', borderColor: '#11162F' },
  chipText: { fontSize: 12, fontWeight: '800', color: '#3D4459' },
  onText: { color: '#FFFFFF' },
  badge: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '800', color: '#4325C9', backgroundColor: '#EEE9FF', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, overflow: 'hidden' },
});
