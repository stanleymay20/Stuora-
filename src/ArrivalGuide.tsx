import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { features } from './backend/features';
import JourneyPlanner from './transit/JourneyPlanner';
import { useLanguage } from './i18n/LanguageProvider';
import type { MessageKey } from './i18n/messages';

const cities = {
  Berlin: 'https://service.berlin.de/dienstleistung/120686/',
  Potsdam: 'https://www.potsdam.de/de/potsdamer-werden',
  'Brandenburg an der Havel': 'https://service.stadt-brandenburg.de/dienstleistungen/-/egov-bis-detail/dienstleistung/245231/show',
};
// Both as published on GISMA's contact page (checked 27 Nov 2026).
const campuses = { Berlin: 'Donaustraße 42, 12043 Berlin', Potsdam: 'Konrad-Zuse-Ring 11, 14469 Potsdam' };
// Ticket contact published in GISMA's student guide (gisma-uas-vcr-guide_jan-2024.pdf).
const ticketMail = 'mailto:potsdam.reception@gisma.com';
const gisma = 'https://www.gisma.com/en/contact-us';
const vbb = 'https://www.vbb.de/fahrinfo/';
type Plan = { home: keyof typeof cities | ''; campus: keyof typeof campuses | ''; arrival: string; done: string[] };
const empty: Plan = { home: '', campus: '', arrival: '', done: [] };

function validDate(date: string) {
  if (!date) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date + 'T12:00:00Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(date);
}

function Choice({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
    style={[s.choice, selected && s.selected]}><Text style={s.link}>{label}</Text></Pressable>;
}

export default function ArrivalGuide({ studentId, onSignIn }: { studentId?: string; onSignIn: () => void }) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<Plan>(empty);
  const [draftDate, setDraftDate] = useState('');
  const [help, setHelp] = useState('');
  // A message key, translated at render so it follows a language switch.
  const [error, setError] = useState<MessageKey | ''>('');
  const [ready, setReady] = useState(!studentId);
  const [retry, setRetry] = useState(0);
  const busy = useRef(false);
  const storageKey = 'arrival-guide:v1:' + studentId;
  useEffect(() => {
    if (!studentId || !open) return;
    let active = true;
    setReady(false);
    AsyncStorage.getItem(storageKey).then(raw => {
      if (!active) return;
      const data = raw ? JSON.parse(raw) : empty;
      if (!data || !(data.home === '' || Object.hasOwn(cities, data.home)) ||
          !(data.campus === '' || Object.hasOwn(campuses, data.campus)) ||
          typeof data.arrival !== 'string' || !validDate(data.arrival) || !Array.isArray(data.done)) throw Error();
      setPlan(data); setDraftDate(data.arrival); setReady(true); setError('');
    }).catch(() => { if (active) setError('arrival.loadFailed'); });
    return () => { active = false; };
  }, [studentId, storageKey, open, retry]);
  async function change(next: Plan) {
    if (busy.current || !ready) return;
    busy.current = true;
    try {
      if (studentId) await AsyncStorage.setItem(storageKey, JSON.stringify(next));
      setPlan(next); setError('');
    } catch { setError('arrival.saveFailed'); }
    finally { busy.current = false; }
  }
  function link(url: string) { void Linking.openURL(url).catch(() => setError('arrival.linkFailed')); }
  const tasks = [
    { id: 'travel-' + plan.campus, name: t('arrival.travel.name'), body: plan.campus ? t('arrival.travel.body', { address: campuses[plan.campus] }) : t('arrival.travel.noCampus'), label: t('arrival.travel.label'), url: vbb, tip: t('arrival.travel.tip'), contact: gisma, contactLabel: t('arrival.travel.contact') },
    { id: 'ticket', name: t('arrival.ticket.name'), body: t('arrival.ticket.body'), label: t('arrival.ticket.label'), url: 'https://www.vbb.de/en/tickets/special-tickets/semester-ticket/', tip: t('arrival.ticket.tip'), contact: ticketMail, contactLabel: t('arrival.ticket.contact'), fallback: gisma, fallbackLabel: t('arrival.ticket.fallback') },
    { id: 'register-' + plan.home, name: t('arrival.register.name'), body: t('arrival.register.body'), label: t('arrival.register.label'), url: plan.home ? cities[plan.home] : '', tip: t(plan.home ? 'arrival.register.tip' : 'arrival.register.noCity'), contact: plan.home ? cities[plan.home] : '', contactLabel: t('arrival.register.contact') },
  ];
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  if (plan.arrival && plan.arrival <= today) tasks.unshift(tasks.pop()!);
  return <View style={s.box}>
    <Choice label={t(open ? 'arrival.close' : 'arrival.open')} onPress={() => setOpen(!open)} />
    {open && <>
      <Text style={s.heading}>{t('arrival.heading')}</Text>
      {!studentId && <Choice label={t('arrival.signIn')} onPress={onSignIn} />}
      {!!error && <Text accessibilityRole="alert">{t(error)}</Text>}
      {!ready ? (error ? <Choice label={t('arrival.retry')} onPress={() => setRetry(retry + 1)} /> : <Text>{t('arrival.loading')}</Text>) : <>
        <Text style={s.label}>{t('arrival.where')}</Text><View style={s.row}>{(Object.keys(cities) as (keyof typeof cities)[]).map(home =>
          <Choice key={home} label={home} selected={plan.home === home} onPress={() => change({ ...plan, home })} />)}</View>
        <Text style={s.label}>{t('arrival.whichCampus')}</Text><View style={s.row}>{(Object.keys(campuses) as (keyof typeof campuses)[]).map(campus =>
          <Choice key={campus} label={t('arrival.campus', { city: campus })} selected={plan.campus === campus} onPress={() => change({ ...plan, campus })} />)}</View>
        <Text style={s.label}>{t('arrival.dateLabel')}</Text><View style={s.row}><TextInput accessibilityLabel={t('arrival.date')} placeholder={t('arrival.datePlaceholder')} maxLength={10} style={s.input} value={draftDate} onChangeText={setDraftDate} />
          <Choice label={t('arrival.setDate')} onPress={() => validDate(draftDate) ? change({ ...plan, arrival: draftDate }) : setError('arrival.dateInvalid')} /></View>
        {tasks.map(task => <View key={task.id} style={s.card}><Text style={s.label}>{task.name}</Text><Text>{task.body}</Text>
          {task.id.startsWith('travel-') && !!plan.campus && !!studentId && features.transitPlanner &&
            <JourneyPlanner destination={campuses[plan.campus]} plannerUrl={vbb} de={language === 'de'} />}
          {!!task.url && <Choice label={task.label} onPress={() => link(task.url)} />}
          <View style={s.row}><Choice label={t('arrival.stuck')} selected={help === task.id} onPress={() => setHelp(help === task.id ? '' : task.id)} />
            {studentId && <Choice label={t(plan.done.includes(task.id) ? 'arrival.undo' : 'arrival.markDone')} onPress={() => change({ ...plan, done: plan.done.includes(task.id) ? plan.done.filter(id => id !== task.id) : [...plan.done, task.id] })} />}</View>
          {help === task.id && <><Text>{task.tip}</Text>{!!task.contact && <Choice label={task.contactLabel} onPress={() => link(task.contact)} />}{'fallback' in task && !!task.fallback && <Choice label={task.fallbackLabel} onPress={() => link(task.fallback)} />}</>}
        </View>)}
      </>}
    </>}
  </View>;
}
const s = StyleSheet.create({
  box: { gap: 10, padding: 16, backgroundColor: '#F5F3FF', borderRadius: 18 },
  heading: { fontSize: 22, fontWeight: '800', color: '#10162F' },
  label: { fontSize: 16, fontWeight: '700', color: '#10162F' },
  choice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: '#FFFFFF', borderRadius: 10 },
  selected: { borderWidth: 2, borderColor: '#4325C9' },
  link: { fontWeight: '700', color: '#4325C9' },
  card: { padding: 14, gap: 8, borderRadius: 12, backgroundColor: '#FFFFFF' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { minHeight: 44, backgroundColor: '#FFFFFF', paddingHorizontal: 12, borderRadius: 8 },
});
