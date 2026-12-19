import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { initialLanguage, translate } from '../i18n/LanguageProvider';

type State = { failed: boolean };
/** Shows a recoverable screen instead of a blank page when rendering throws. */
export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State { return { failed: true }; }
  componentDidCatch(error: unknown) {
    // Log the error type only; component state may contain private messages.
    console.error('GISMATE render failure', error instanceof Error ? error.name : 'unknown');
  }
  private reload = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.location.assign(window.location.pathname);
      return;
    }
    this.setState({ failed: false });
  };
  render() {
    if (!this.state.failed) return this.props.children;
    // Rendered outside the language provider (it also catches the provider's failures), so it
    // reads the remembered or device language directly.
    const language = initialLanguage();
    const t = (key: 'error.title' | 'error.body' | 'error.reload') => translate(language, key);
    return (
      <View style={styles.wrap} accessibilityRole="alert">
        <Text style={styles.title}>{t('error.title')}</Text>
        <Text style={styles.body}>{t('error.body')}</Text>
        <Pressable accessibilityRole="button" onPress={this.reload} style={styles.button}><Text style={styles.buttonText}>{t('error.reload')}</Text></Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, backgroundColor: '#FAFAFD' },
  title: { fontSize: 22, fontWeight: '900', color: '#11162F' },
  body: { fontSize: 14, color: '#4A5166', textAlign: 'center', maxWidth: 360 },
  button: { minHeight: 48, paddingHorizontal: 20, justifyContent: 'center', borderRadius: 12, backgroundColor: '#5635E7' },
  buttonText: { color: '#FFFFFF', fontWeight: '900' },
});
