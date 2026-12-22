import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AnimatedStuoraMascot from './AnimatedStuoraMascot';
import { useLanguage } from '../i18n/LanguageProvider';

/**
 * The floating Bot is a character, not a cropped illustration in a round icon.
 * Motion remains decorative and never moves the tappable, accessible Pressable.
 * Only the existing deterministic, read-only GISMATE Bot opens on press.
 */
export default function FloatingStuoraBot({
  onPress,
  desktop,
  compact = false,
  visible = true,
}: {
  onPress: () => void;
  desktop: boolean;
  /** Desktop below 1280 px: the 56 px button instead of the 106 x 134 character. */
  compact?: boolean;
  visible?: boolean;
}) {
  // Safe default: no motion until the device's preference can be read.
  const { t } = useLanguage();
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(value => { if (mounted) setReduceMotion(value); })
      .catch(() => { /* Keep motion disabled if the setting is unavailable. */ });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      if (mounted) setReduceMotion(value);
    });
    return () => { mounted = false; subscription.remove(); };
  }, []);

  if (!visible) return null;

  // Gen-3 audit: on phones the 106×134 character covered listing actions.
  // Use a standard 56 px floating button that keeps the same accessible name.
  if (!desktop || compact) {
    return (
      <View pointerEvents="box-none" style={[styles.host, desktop ? styles.desktopHost : styles.mobileHost]}>
        <Pressable
          testID="floating-stuora-bot"
          accessibilityRole="button"
          accessibilityLabel={t('bot.open')}
          accessibilityHint={t('bot.openHint')}
          onPress={onPress}
          style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
        >
          <View pointerEvents="none" style={styles.fabMascot}><AnimatedStuoraMascot reducedMotion={reduceMotion} active={visible} /></View>
        </Pressable>
      </View>
    );
  }

  return (
    <View pointerEvents="box-none" style={[styles.host, desktop ? styles.desktopHost : styles.mobileHost]}>
      <Pressable
        testID="floating-stuora-bot"
        accessibilityRole="button"
        // The name contains the visible words (WCAG 2.5.3 label in name).
        accessibilityLabel={t('bot.openDesktop')}
        accessibilityHint={t('bot.openHint')}
        onPress={onPress}
        style={({ pressed }) => [styles.launcher, pressed && styles.pressed]}
      >
        <View pointerEvents="none" style={styles.mascotFrame}>
          <View style={styles.mascotScaled}><AnimatedStuoraMascot reducedMotion={reduceMotion} active={visible} /></View>
        </View>
        <View style={styles.caption}><Text style={styles.captionText}>{t('bot.askMe')}</Text></View>
        <Text style={styles.beta}>{t('bot.searchBeta')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute', right: 9, zIndex: 30, elevation: 14,
    alignItems: 'center', justifyContent: 'center',
  },
  mobileHost: { bottom: 78, right: 14 },
  fab: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#EEE9FF', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF', shadowColor: '#11162F', shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 8, overflow: 'hidden' },
  // 116×127 rig scaled to 0.4 (≈46×51) and centred inside the 56 px button.
  fabMascot: { position: 'absolute', left: -30, top: -35.5, transform: [{ scale: 0.4 }] },
  desktopHost: { bottom: 22, right: 20 },
  launcher: {
    width: 106, minHeight: 134,
    alignItems: 'center', justifyContent: 'center',
    // No clipping: antennae, fingertips, underside light and hover shadow remain visible.
    overflow: 'visible',
  },
  mascotFrame: { width: 100, height: 101, alignItems: 'center', position: 'relative', overflow: 'visible' },
  mascotScaled: { position: 'absolute', top: -11, left: -8, transform: [{ scale: 0.82 }] },
  pressed: { opacity: 0.85 },
  caption: {
    backgroundColor: '#5635E7', borderRadius: 999,
    paddingHorizontal: 11, paddingVertical: 5, marginTop: -2,
    borderWidth: 2, borderColor: '#FFFFFF',
  },
  captionText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  beta: { marginTop: 3, fontSize: 11, letterSpacing: 0.5, color: '#493B7B', fontWeight: '800' },
});
