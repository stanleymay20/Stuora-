import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLanguage } from './i18n/LanguageProvider';
import type { MessageKey } from './i18n/messages';

const opportunities = [
  {
    id: 'erasmus-traineeship', copy: 'erasmus',
    url: 'https://erasmus-plus.ec.europa.eu/opportunities/individuals/students/traineeships-abroad-for-students',
  },
  {
    id: 'fes-international', copy: 'fes',
    url: 'https://www.fes.de/studienfoerderung/stipendium/grundfoerderung-fuer-auslaender-innen',
    moreUrl: 'https://www.fes.de/studienfoerderung/information-in-english/', moreLabel: 'funding.fes.more' as MessageKey,
  },
];

type Progress = 'Saved' | 'Applied' | null;

function FundingCard({ award, userId }: { award: typeof opportunities[number]; userId: string }) {
  const key = 'funding:' + userId + ':' + award.id;
  const { t } = useLanguage();
  const text = (part: 'title' | 'details' | 'terms') => t(`funding.${award.copy}.${part}` as MessageKey);
  const [progress, setProgress] = useState<Progress>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<MessageKey | ''>('');
  const writing = useRef(false);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(key).then(value => {
      if (active) { setProgress(value === 'Saved' || value === 'Applied' ? value : null); setReady(true); }
    }).catch(() => { if (active) setError('funding.readFailed'); });
    return () => { active = false; };
  }, [key]);
  async function update(value: Progress) {
    if (!ready || writing.current) return;
    writing.current = true;
    try {
      if (value) await AsyncStorage.setItem(key, value);
      else await AsyncStorage.removeItem(key);
      setProgress(value); setError('');
    } catch { setError('funding.saveFailed'); }
    finally { writing.current = false; }
  }
  return <View style={styles.card}>
    <Text style={styles.title}>{text('title')}</Text>
    <Text>{text('details')}</Text><Text>{text('terms')}</Text>
    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(award.url).catch(() => setError('funding.linkFailed'))}>
      <Text style={styles.action}>{t('funding.official')}</Text>
    </Pressable>
    {'moreUrl' in award && !!award.moreUrl && <Pressable accessibilityRole="link" onPress={() => Linking.openURL(award.moreUrl).catch(() => setError('funding.linkFailed'))}>
      <Text style={styles.action}>{t(award.moreLabel)}</Text>
    </Pressable>}
    {progress && <Text>{t('funding.status', { status: t(`funding.status.${progress}`) })}</Text>}
    <View style={styles.row}>
      {progress === null && <Pressable accessibilityRole="button" disabled={!ready} onPress={() => update('Saved')}><Text style={styles.action}>{t('funding.save')}</Text></Pressable>}
      {progress !== 'Applied' && <Pressable accessibilityRole="button" disabled={!ready} onPress={() => update('Applied')}><Text style={styles.action}>{t('funding.markApplied')}</Text></Pressable>}
      {progress && <Pressable accessibilityRole="button" onPress={() => update(null)}><Text style={styles.action}>{t('funding.clear')}</Text></Pressable>}
    </View>
    {!!error && <Text accessibilityRole="alert">{t(error)}</Text>}
  </View>;
}

export default function StudentFunding({ userId }: { userId: string }) {
  const { t } = useLanguage();
  return <View style={styles.list}>
    <Text>{t('funding.intro')}</Text>
    {opportunities.map(award => <FundingCard key={userId + award.id} userId={userId} award={award} />)}
  </View>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 10 },
  title: { color: '#10162F', fontSize: 19, fontWeight: '700' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  list: { gap: 14 },
  action: { color: '#4325C9', fontWeight: '700', paddingVertical: 12 },
});
