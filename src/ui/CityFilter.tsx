import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLanguage } from '../i18n/LanguageProvider';
import { colors } from './tokens';

/**
 * The one city filter used by every list (Listings, Jobs/Events/Trips, Groups, People): same visible
 * label, placeholder and clear button in both languages. `accessibilityLabel` stays specific to the list
 * ("Filter groups by city"), so screen readers still say what is being filtered. Each screen keeps its
 * own starting value (Listings and Community start from the city chosen in the top bar).
 */
export function CityFilter({ value, onChange, accessibilityLabel, hint }: {
  value: string; onChange: (city: string) => void; accessibilityLabel: string; hint?: string;
}) {
  const { t } = useLanguage();
  return <View style={styles.field}>
    <Text style={styles.label}>{t('filter.city')}</Text>
    <View style={styles.row}>
      <TextInput value={value} onChangeText={onChange} accessibilityLabel={accessibilityLabel} maxLength={120}
        placeholder={t('filter.allCities')} placeholderTextColor={colors.textSubtle} style={styles.input}
        autoCorrect={false} autoComplete="off" />
      {value.trim() ? <Pressable accessibilityRole="button" accessibilityLabel={t('filter.clearCity')} onPress={() => onChange('')}
        style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
        <Text style={styles.clearText}>{t('filter.clearCityShort')}</Text>
      </Pressable> : null}
    </View>
    {hint ? <Text style={styles.hint}>{hint}</Text> : null}
  </View>;
}

const styles = StyleSheet.create({
  field: { flexGrow: 1, flexBasis: 200, minWidth: 150, maxWidth: 420, gap: 6 },
  label: { fontSize: 13, fontWeight: '800', color: '#252B4A' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: { flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: '#D5D7E2', paddingHorizontal: 12, backgroundColor: colors.surface, color: colors.text, fontSize: 15 },
  clear: { minHeight: 44, minWidth: 44, paddingHorizontal: 12, borderRadius: 12, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.violetTint },
  clearText: { color: colors.violetDeep, fontWeight: '800', fontSize: 14 },
  pressed: { opacity: 0.75 },
  hint: { fontSize: 12, color: colors.textMuted },
});
