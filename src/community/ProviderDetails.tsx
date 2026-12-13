import React, { useState } from 'react';
import { Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { features } from '../backend/features';
import { safeExternalFeedUrl, type Opportunity, type SourceStatus } from '../backend/externalFeedReply';
import JourneyPlanner from '../transit/JourneyPlanner';
import { modalAnimation } from '../ui/modalAnimation';

export const germanDevice = () => Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith('de');

export function providerDate(iso: string, de: boolean) {
  return new Intl.DateTimeFormat(de ? 'de-DE' : 'en-GB', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin',
  }).format(new Date(iso)) + (de ? ' Uhr (Berlin)' : ' (Berlin time)');
}

type Props = {
  item: Opportunity; source: SourceStatus; saved: boolean; saving: boolean;
  onSave: () => Promise<void>; close: () => void; de: boolean; switchLanguage: () => void;
};

export default function ProviderDetails({ item, source, saved, saving, onSave, close, de, switchLanguage }: Props) {
  const [planner, setPlanner] = useState(false);
  const [message, setMessage] = useState('');
  const [copyManually, setCopyManually] = useState(false);
  const event = item.source === 'ticketmaster';
  const date = event ? item.startsAt : item.postedAt;
  const url = safeExternalFeedUrl(item.source, item.url);
  const destination = [item.subtitle, item.location].filter(Boolean).join(', ');
  const handoff = event ? (de ? 'Tickets bei Ticketmaster' : 'Tickets on Ticketmaster')
    : (de ? 'Zur Stellenanzeige' : 'View original vacancy');
  async function share() {
    if (!url) return;
    setMessage('');
    try {
      if (Platform.OS !== 'web') await Share.share({ message: item.title + '\n' + url });
      else if (navigator.share) await navigator.share({ title: item.title, url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage(de ? 'Link kopiert' : 'Link copied');
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setCopyManually(true);
    }
  }
  function open(href: string) {
    setMessage('');
    void Linking.openURL(href).catch(() => setMessage(de ? 'Link konnte nicht geöffnet werden.' : 'Could not open the link.'));
  }
  return <Modal visible animationType={modalAnimation('slide')} onRequestClose={close}>
    <SafeAreaView style={s.screen}>
      <View style={s.bar}>
        <Pressable accessibilityRole="button" onPress={close} style={s.action}>
          <Text style={s.link}>{de ? '‹ Zurück' : '‹ Back'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={switchLanguage} style={s.action}>
          <Text style={s.link}>{de ? 'English' : 'Deutsch'}</Text>
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body} testID="provider-details">
        <View style={s.card}>
          <Text style={s.tag}>{event ? (de ? 'VERANSTALTUNG' : 'EVENT') : 'JOB'}</Text>
          <Text accessibilityRole="header" style={s.title}>{item.title}</Text>
          {!!item.subtitle && <Text style={s.subtitle}>{item.subtitle}</Text>}
          {!!item.location && <Text style={s.text}>{item.location}</Text>}
          {!!date && <Text style={s.text}>{event ? '' : de ? 'Veröffentlicht am ' : 'Posted '}{providerDate(date, de)}</Text>}
          <Text style={s.note}>{de ? 'Quelle' : 'Source'} · {source.label}</Text>
          {source.id === 'adzuna' && <Pressable accessibilityRole="link" style={s.adzuna} onPress={() => open(source.url)}>
            <Text style={s.brand}>Adzuna</Text>
          </Pressable>}
          <View style={s.actions}>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: saved, disabled: saving }} disabled={saving}
              style={s.action} onPress={() => {
                setMessage('');
                void onSave().catch(() => setMessage(de ? 'Speichern fehlgeschlagen.' : 'Could not update saved items.'));
              }}>
              <Text style={s.link}>{saved ? (de ? 'Aus Merkliste entfernen' : 'Remove from saved') : (de ? 'Merken' : 'Save')}</Text>
            </Pressable>
            {!!url && <Pressable accessibilityRole="button" style={s.action} onPress={() => void share()}>
              <Text style={s.link}>{de ? 'Teilen' : 'Share'}</Text>
            </Pressable>}
          </View>
          <Text style={s.note}>{de ? 'Auf diesem Gerät gemerkt, solange im aktuellen Suchergebnis vorhanden.' : 'Saved on this device. Only items in the current results are shown.'}</Text>
          {!!message && <Text accessibilityLiveRegion="polite" style={s.text}>{message}</Text>}
          {copyManually && <Text selectable style={s.text}>{url}</Text>}
          {!!url && <>
            <Pressable accessibilityRole="link" style={s.primary} onPress={() => open(url)}>
              <Text style={s.white}>{handoff} ↗</Text>
            </Pressable>
            <Text style={s.note}>{de ? 'Externe Seite' : 'External site'} · {new URL(url).hostname}</Text>
          </>}
        </View>
        {event && features.transitPlanner && <View style={s.card}>
          <Text style={s.subtitle}>{de ? 'Anreise mit dem VBB' : 'Getting there with VBB'}</Text>
          <Text style={s.note}>{de ? 'Berlin und Brandenburg · nächste Abfahrten, keine Planung für das Veranstaltungsdatum.' : 'Berlin and Brandenburg · next departures, not the event date.'}</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: planner }} style={s.action} onPress={() => setPlanner(!planner)}>
            <Text style={s.link}>{planner ? (de ? 'Schließen' : 'Hide planner') : (de ? 'Verbindung planen' : 'Plan journey')}</Text>
          </Pressable>
          {planner && <JourneyPlanner destination={destination} editableDestination plannerUrl="https://www.vbb.de/fahrinfo/" de={de} />}
        </View>}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6F6FC' },
  bar: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 18, paddingVertical: 6, flexDirection: 'row', justifyContent: 'space-between' },
  body: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 16, gap: 16, paddingBottom: 52 },
  card: { padding: 20, borderRadius: 20, backgroundColor: '#fff', gap: 10, borderColor: '#E5E5F0', borderWidth: 1 },
  tag: { color: '#4325C9', fontWeight: '800', letterSpacing: 1.4, fontSize: 12 },
  title: { color: '#11162F', fontSize: 26, fontWeight: '900' },
  subtitle: { color: '#232747', fontSize: 18, fontWeight: '700' },
  text: { color: '#333955', fontSize: 15, lineHeight: 22 },
  note: { color: '#555C72', lineHeight: 19, fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { backgroundColor: '#EDE9FF', borderRadius: 12, paddingHorizontal: 14, minHeight: 46, justifyContent: 'center', alignSelf: 'flex-start', maxWidth: '100%' },
  link: { fontWeight: '700', color: '#3921AA' },
  primary: { marginTop: 6, backgroundColor: '#4325C9', padding: 15, borderRadius: 12 },
  white: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  adzuna: { minWidth: 116, minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', alignItems: 'center' },
  brand: { fontSize: 16, lineHeight: 23, color: '#1B5E20', fontWeight: '800', textDecorationLine: 'underline' },
});
