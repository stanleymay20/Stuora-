import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CatalogueAccess } from './studentAccess';

// Shown instead of member-posted listings, photos and groups when the viewer
// is signed out or has not confirmed their email yet. Sign-in, recovery,
// legal, privacy, safety and support stay reachable from Profile.
export default function StudentCatalogueGate({ access, onAccount }: {
  access: Exclude<CatalogueAccess, 'member'>; onAccount: () => void;
}) {
  const signedOut = access === 'signed-out';
  return <View accessibilityRole="summary" testID="student-catalogue-gate" style={s.panel}>
    <Text style={s.title}>{signedOut ? 'For GISMATE members' : 'Confirm your email address'}</Text>
    <Text style={s.body}>{signedOut
      ? 'Listings, profiles, photos and groups are visible only to signed-in members. Sign in, or create a free account with any email address.'
      : 'Open the confirmation link we emailed you, then come back. You can still export your data or delete your account from Profile.'}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={signedOut ? 'Sign in to browse' : 'Open Profile'}
      onPress={onAccount} style={({ pressed }) => [s.button, pressed && s.pressed]}>
      <Text style={s.buttonText}>{signedOut ? 'Sign in to browse' : 'Open Profile'}</Text>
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
