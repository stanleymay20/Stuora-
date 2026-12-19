import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CatalogueAccess } from './studentAccess';
import { useLanguage } from '../i18n/LanguageProvider';

// Shown instead of member-posted listings, photos and groups when the viewer
// is signed out or has not confirmed their email yet. Sign-in, recovery,
// legal, privacy, safety and support stay reachable from Profile.
export default function StudentCatalogueGate({ access, onAccount }: {
  access: Exclude<CatalogueAccess, 'member'>; onAccount: () => void;
}) {
  const { t } = useLanguage();
  const signedOut = access === 'signed-out';
  return <View accessibilityRole="summary" testID="student-catalogue-gate" style={s.panel}>
    <Text style={s.title}>{t(signedOut ? 'gate.membersTitle' : 'gate.confirmTitle')}</Text>
    <Text style={s.body}>{t(signedOut ? 'gate.membersBody' : 'gate.confirmBody')}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={t(signedOut ? 'gate.signIn' : 'gate.profile')}
      onPress={onAccount} style={({ pressed }) => [s.button, pressed && s.pressed]}>
      <Text style={s.buttonText}>{t(signedOut ? 'gate.signIn' : 'gate.profile')}</Text>
    </Pressable>
  </View>;
}

const s = StyleSheet.create({
  panel: { backgroundColor: '#FFFFFF', padding: 22, borderRadius: 18, borderWidth: 1, borderColor: '#E9EAF1', gap: 12, alignItems: 'flex-start' },
  title: { color: '#11162F', fontSize: 18, fontWeight: '800' },
  body: { color: '#454B68', fontSize: 14, lineHeight: 21, maxWidth: 560 },
  button: { backgroundColor: '#4930BB', borderRadius: 12, paddingHorizontal: 16, minHeight: 48, justifyContent: 'center' },
  pressed: { opacity: 0.85 },
  buttonText: { color: '#FFFFFF', fontWeight: '800' },
});
