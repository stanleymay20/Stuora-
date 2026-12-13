import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ProviderDetails, { providerDate } from './ProviderDetails';
import { useLanguage } from '../i18n/LanguageProvider';
import { useAuth } from '../account/AuthProvider';
import { isPlausibleCity } from '../ai/botCore';
import { loadExternalFeed, ServiceError, type FeedReply } from '../backend/externalData';
import { externalFeedOutcome, type FeedKind } from '../backend/externalFeedReply';

type RequestState = { phase: 'loading' | 'disabled' } | { phase: 'error'; message: string } | { phase: 'ready'; reply: FeedReply };

/** Third-party jobs/events, fetched and cached server-side. */
export default function ExternalFeed({ kind, city, search, refreshKey = 0 }: { kind: FeedKind; city: string; search: string; refreshKey?: number }) {
  const { session } = useAuth();
  const cityName = city.trim();
  const query = search.trim().slice(0, 60);
  return (
    <View style={styles.panel} testID={`external-${kind}`}>
      <Text accessibilityRole="header" style={styles.title}>More {kind} from external sources</Text>
      <Text style={styles.muted}>These come from the providers named on each entry, not from GISMATE students. View details here. Links marked ↗ open the provider’s site.</Text>
      {!session ? <Text style={styles.muted}>Sign in to see external {kind}.</Text>
        : !isPlausibleCity(cityName) ? <Text style={styles.muted}>Choose a city using the filter above to see external {kind}.</Text>
        : <ExternalFeedRequest key={JSON.stringify([session.user.id, kind, cityName, query])} kind={kind} city={cityName} query={query} refreshKey={refreshKey} />}
    </View>
  );
}

function ExternalFeedRequest({ kind, city, query, refreshKey }: { kind: FeedKind; city: string; query: string; refreshKey: number }) {
  const { session } = useAuth();
  const storageKey = 'gismate:provider-saved:' + session?.user.id + ':' + kind;
  const de = useLanguage().language === 'de';
  const [selected, setSelected] = useState('');
  const [saved, setSaved] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [onlySaved, setOnlySaved] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey).then(raw => {
      const ids: unknown = JSON.parse(raw ?? '[]');
      if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) throw new Error();
      if (active) setSaved(ids);
    }).catch(() => { if (active) setStorageFailed(true); });
    return () => { active = false; };
  }, [storageKey]);
  async function toggleSave() {
    if (!saved || saving || !selected) return;
    const next = saved.includes(selected) ? saved.filter(id => id !== selected) : [...saved, selected];
    setSaving(true);
    try {
      if (next.length) await AsyncStorage.setItem(storageKey, JSON.stringify(next));
      else await AsyncStorage.removeItem(storageKey);
      setSaved(next);
    } finally { setSaving(false); }
  }
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<RequestState>({ phase: 'loading' });
  const [linkError, setLinkError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setState({ phase: 'loading' });
    setSelected('');
    setLinkError(false);
    loadExternalFeed(kind, city, query, controller.signal).then(reply => {
      if (!controller.signal.aborted) setState({ phase: 'ready', reply });
    }, error => {
      if (controller.signal.aborted) return;
      if (error instanceof ServiceError && error.code === 'FEATURE_DISABLED') {
        setState({ phase: 'disabled' });
        return;
      }
      setState({ phase: 'error', message: error instanceof ServiceError ? error.message : 'External listings are unavailable right now.' });
    });
    return () => controller.abort();
  }, [kind, city, query, revision, refreshKey]);

  const retry = () => setRevision(n => n + 1);
  const openProvider = async (url: string) => {
    setLinkError(false);
    try { await Linking.openURL(url); } catch { setLinkError(true); }
  };
  const reply = state.phase === 'ready' ? state.reply : null;
  const current = reply?.items.find(i => i.id === selected);
  const provider = reply?.sources.find(src => src.id === current?.source);
  const savedCount = reply?.items.filter(i => saved?.includes(i.id)).length ?? 0;
  const outcome = reply ? externalFeedOutcome(reply) : null;
  return (
    <>
      {state.phase === 'loading' ? <ActivityIndicator accessibilityLabel={`Loading external ${kind}`} /> : null}
      {state.phase === 'disabled' ? <Text style={styles.muted}>External {kind} aren’t enabled yet. GISMATE listings are separate.</Text> : null}
      {state.phase === 'error' ? <Text accessibilityRole="alert" style={styles.error}>{state.message}</Text> : null}
      {outcome === 'unavailable' ? <Text accessibilityRole="alert" style={styles.error}>External {kind} couldn’t be checked. Try again shortly.</Text> : null}
      {outcome === 'partial' ? <Text accessibilityRole="alert" style={styles.error}>Some external sources are unavailable. Results may be incomplete.</Text> : null}
      {outcome === 'empty' ? <Text style={styles.muted}>No external {kind} found for {city}.</Text> : null}
      {state.phase === 'error' || outcome === 'unavailable' || outcome === 'partial' ? (
        <Pressable accessibilityRole="button" onPress={retry} style={styles.retry}>
          <Text style={styles.itemSource}>Retry external {kind}</Text>
        </Pressable>
      ) : null}
      {linkError ? <Text accessibilityRole="alert" style={styles.error}>The provider’s website couldn’t be opened.</Text> : null}
      {storageFailed && <Text accessibilityRole="alert" style={styles.error}>Saved items are unavailable on this device.</Text>}
      {current && provider && <ProviderDetails key={current.id} item={current} source={provider} close={() => setSelected('')}
        saved={!!saved?.includes(current.id)} saving={!saved || saving} onSave={toggleSave} />}
      {reply && reply.items.length > 0 && !storageFailed && <Pressable accessibilityRole="button" disabled={!savedCount && !onlySaved} accessibilityState={{ selected: onlySaved, disabled: !savedCount && !onlySaved }}
        style={styles.retry} onPress={() => setOnlySaved(!onlySaved)}>
        <Text style={styles.itemTitle}>{onlySaved ? (de ? 'Alle anzeigen' : 'Show all') : (de ? 'Gemerkt in dieser Suche' : 'Saved in these results')} ({savedCount})</Text>
      </Pressable>}
      {(kind === 'events' ? [...(reply?.items ?? [])].sort((a,b) => (a.startsAt ? Date.parse(a.startsAt) : Infinity) - (b.startsAt ? Date.parse(b.startsAt) : Infinity) || a.id.localeCompare(b.id)) : reply?.items ?? []).filter(i => !onlySaved || saved?.includes(i.id)).map(item => {
        const source = reply?.sources.find(src => src.id === item.source);
        return (
          <View key={item.id} style={styles.item}>
            <Pressable accessibilityRole="button" accessibilityLabel={`${item.title}, ${item.source}, ${de ? 'Details anzeigen' : 'View details'}`}
              onPress={() => setSelected(item.id)} style={({ pressed }) => [styles.itemLink, pressed && styles.pressed]}>
              <Text style={styles.itemTitle}>{item.title}</Text>
              <Text style={styles.itemMeta}>{[item.subtitle, item.location, item.startsAt ? providerDate(item.startsAt, de) : null].filter(Boolean).join(' · ')}</Text>
              <Text style={styles.itemSource}>{de ? 'Quelle' : 'Source'} · {source?.label ?? item.source} · {saved?.includes(item.id) ? (de ? 'Gemerkt · ' : 'Saved · ') : ''}{de ? 'Details anzeigen' : 'View details'} ›</Text>
            </Pressable>
            {item.source === 'adzuna' && source ? (
              // Adzuna API terms: every displayed advert carries "Adzuna", at least
              // 116 × 23 px, linked to Adzuna's local site (the validated source URL).
              <Pressable accessibilityRole="link" accessibilityLabel="Adzuna, opens adzuna website" testID="adzuna-advert-label"
                onPress={() => void openProvider(source.url)} style={styles.adzunaLabel}>
                <Text style={styles.adzunaText}>Adzuna</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
      {reply?.sources.length ? (
        <View style={styles.attribution}>
          {reply.sources.map(src => (
            <Pressable key={src.id} accessibilityRole="link" onPress={() => void openProvider(src.url)}>
              <Text style={styles.attributionText}>{src.status === 'ok' ? src.label : `${src.label} (unavailable)`} ↗</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#E9EAF1', padding: 16, gap: 10 },
  title: { fontSize: 16, fontWeight: '900', color: '#11162F' },
  muted: { fontSize: 12, color: '#555C72', lineHeight: 18 },
  error: { fontSize: 12, color: '#A3123A' },
  item: { borderTopWidth: 1, borderTopColor: '#E9EAF1', paddingTop: 10, gap: 6 },
  itemLink: { gap: 3, minHeight: 44 },
  // Adzuna's minimum is 116 × 23 px; 44 high also meets the touch-target size.
  adzunaLabel: { alignSelf: 'flex-start', minWidth: 116, minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center',
    borderRadius: 6, borderWidth: 1, borderColor: '#2E7D32', backgroundColor: '#FFFFFF' },
  adzunaText: { fontSize: 16, lineHeight: 23, fontWeight: '800', color: '#1B5E20', textDecorationLine: 'underline' },
  pressed: { opacity: 0.7 },
  retry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  itemTitle: { fontSize: 14, fontWeight: '800', color: '#11162F' },
  itemMeta: { fontSize: 12, color: '#3D4459' },
  itemSource: { fontSize: 11, color: '#4325C9', fontWeight: '700' },
  attribution: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, borderTopWidth: 1, borderTopColor: '#E9EAF1', paddingTop: 8 },
  attributionText: { fontSize: 11, color: '#555C72', textDecorationLine: 'underline', paddingVertical: 6 },
});
