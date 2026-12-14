import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLanguage, type Language } from './LanguageProvider';

const NAMES: Record<Language, string> = { de: 'Deutsch', en: 'English' };

/** Visible "Deutsch | English" selector. Each name is written in its own language. */
export function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage, t } = useLanguage();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('language.label')} style={s.group} testID="language-switch">
      {(['de', 'en'] as const).map((option, index) => (
        <React.Fragment key={option}>
          {index > 0 && <Text style={s.divider} importantForAccessibility="no" aria-hidden>|</Text>}
          {/* aria-checked for the web (react-native-web does not derive it from accessibilityState); accessibilityState for native. */}
          <Pressable accessibilityRole="radio" accessibilityState={{ checked: language === option }} aria-checked={language === option}
            accessibilityLabel={NAMES[option]} onPress={() => setLanguage(option)}
            style={({ pressed }) => [s.option, pressed && s.pressed]}>
            <Text style={[s.text, language === option && s.active]}>{compact ? option.toUpperCase() : NAMES[option]}</Text>
          </Pressable>
        </React.Fragment>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  group: { flexDirection: 'row', alignItems: 'center' },
  option: { minHeight: 44, minWidth: 44, paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center' },
  pressed: { opacity: 0.7 },
  divider: { color: '#8A8FA3' },
  text: { color: '#555C72', fontWeight: '600' },
  active: { color: '#3921AA', fontWeight: '800', textDecorationLine: 'underline' },
});
