// VBB journey planning inside the arrival guide's "Plan your first campus trip"
// step. The request goes to the external-data Edge Function (signed-in members
// only); the VBB key never reaches the app. Times are Berlin local time as VBB
// publishes them, shown exactly as the server returns them.
import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { invokeFunction, planJourney, ServiceError, type JourneyReply, type TransitLeg, type TransitTrip } from '../backend/externalData';

/** "2026-12-11T22:07:00+01:00" → "22:07" (Berlin wall-clock time, no device time-zone conversion). */
export const clock = (iso: string) => iso.slice(11, 16);
const day = (iso: string) => iso.slice(0, 10);
const delay = (planned: string, realtime: string | null) => {
  if (!realtime) return 0;
  return Math.round((Date.parse(realtime) - Date.parse(planned)) / 60000);
};

function Leg({ leg }: { leg: TransitLeg }) {
  const late = delay(leg.from.planned, leg.from.realtime);
  const what = leg.mode === 'ride'
    ? `${leg.line ?? 'Train'}${leg.direction ? ' towards ' + leg.direction : ''}`
    : leg.mode === 'walk' ? 'Walk' : 'Change';
  return <View style={s.leg} testID="journey-leg">
    <Text style={s.legTitle}>{what}</Text>
    <Text>{clock(leg.from.realtime ?? leg.from.planned)} {leg.from.name}{leg.from.platform ? ` · platform ${leg.from.platform}` : ''}
      {late > 0 ? ` · ${late} min late` : ''}</Text>
    <Text>{clock(leg.to.realtime ?? leg.to.planned)} {leg.to.name}</Text>
  </View>;
}

function Trip({ trip, today }: { trip: TransitTrip; today: string }) {
  const summary = `${clock(trip.departure)} → ${clock(trip.arrival)}`
    + (trip.durationMinutes !== null ? ` · ${trip.durationMinutes} min` : '')
    + ` · ${trip.changes === 0 ? 'no changes' : trip.changes === 1 ? '1 change' : trip.changes + ' changes'}`
    + (day(trip.departure) !== today ? ` · ${day(trip.departure)}` : '');
  return <View style={s.trip} testID="journey-trip">
    <Text style={s.tripTitle}>{summary}</Text>
    {trip.legs.map((leg, i) => <Leg key={i} leg={leg} />)}
  </View>;
}

const MESSAGES: Record<string, string> = {
  FEATURE_DISABLED: 'Live journey planning is not switched on yet. Use the VBB planner link above.',
  AUTH: 'Sign in again to plan a journey.',
  RATE_LIMIT: 'Too many lookups. Try again in a few minutes.',
  NO_RESPONSE: 'No connection to GISMATE. Check your internet connection and try again.',
};

export default function JourneyPlanner({ destination, plannerUrl }: { destination: string; plannerUrl: string }) {
  const [availability, setAvailability] = useState<'checking' | 'off' | 'test' | 'production' | 'unknown'>('checking');
  const [retry, setRetry] = useState(0);
  const [from, setFrom] = useState('');
  const [reply, setReply] = useState<JourneyReply | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const last = useRef<AbortController | null>(null);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

  useEffect(() => {
    const check = new AbortController();
    // Never collect a location just to find out whether journeys are enabled.
    void invokeFunction<{ transit?: { environment?: string } | null }>('external-data', { action: 'status' }, check.signal)
      .then(status => {
        if (check.signal.aborted) return;
        const mode = status?.transit?.environment;
        setAvailability(status?.transit === null ? 'off' : mode === 'production' || mode === 'test' ? mode : 'unknown');
      }).catch(() => { if (!check.signal.aborted) setAvailability('unknown'); });
    return () => { check.abort(); last.current?.abort(); };
  }, [retry]);

  function editStart(value: string) {
    last.current?.abort();
    last.current = null;
    setFrom(value);
    setBusy(false);
    setReply(null);
    setProblem('');
  }

  async function search() {
    const start = from.trim();
    if (start.length < 2) { setProblem('Enter a stop, station or address to start from.'); return; }
    last.current?.abort();
    const controller = new AbortController();
    last.current = controller;
    setBusy(true); setProblem(''); setReply(null);
    try {
      const r = await planJourney(start, destination, controller.signal);
      if (!controller.signal.aborted) setReply(r);
    } catch (err) {
      if (controller.signal.aborted) return;
      const code = err instanceof ServiceError ? err.code : 'UNAVAILABLE';
      if (code === 'FEATURE_DISABLED') setAvailability('off');
      setProblem(MESSAGES[code] ?? (err instanceof ServiceError ? err.message : 'VBB journey planning is unavailable right now. Use the VBB planner link above.'));
    } finally { if (last.current === controller) setBusy(false); }
  }

  if (availability === 'checking' || availability === 'off') {
    return <View style={s.box} testID="journey-planner">
      <Text accessibilityLiveRegion="polite" style={s.hint}>{availability === 'checking'
        ? 'Checking VBB availability…'
        : 'Use the VBB planner above for departure times. In-app journey planning is currently off.'}</Text>
      {availability === 'off' && <Pressable accessibilityRole="button" style={s.retry}
        onPress={() => { setAvailability('checking'); setRetry(n => n + 1); setProblem(''); }}>
        <Text style={s.inline}>Check availability again</Text>
      </Pressable>}
    </View>;
  }

  return <View style={s.box} testID="journey-planner">
    <Text style={s.label}>Find a connection</Text>
    {availability === 'test' && !reply && <Text style={s.notice} testID="journey-test-notice">GISMATE uses VBB’s test system; access to the live timetable has not been granted yet. Confirm times in the official VBB planner before travelling.</Text>}
    {availability === 'unknown' && <Text style={s.hint}>We couldn’t check VBB availability. You can still try a search or open the planner above.</Text>}
    <View style={s.row}>
      <TextInput accessibilityLabel="Starting point" placeholder="Stop, station or address" maxLength={120} style={s.input}
        value={from} onChangeText={editStart} onSubmitEditing={() => void search()} />
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => void search()} style={s.button}>
        <Text style={s.buttonText}>{busy ? 'Searching…' : 'Find connections'}</Text>
      </Pressable>
    </View>
    {!!problem && <Text accessibilityRole="alert" testID="journey-problem">{problem}</Text>}
    {reply && <>
      {reply.environment === 'test' && <Text style={s.notice} testID="journey-test-system">
        From VBB’s test system, not the live timetable: connections may differ. Check them in the VBB planner before you travel.
      </Text>}
      {reply.status === 'unknown_place' && <Text accessibilityRole="alert" testID="journey-empty">
        VBB could not find {reply.from ? 'the destination' : 'that starting point'}. Try a station name, such as “Alexanderplatz”.
      </Text>}
      {reply.status === 'no_connection' && <Text accessibilityRole="alert" testID="journey-empty">
        VBB found no connection for the next departures. Try a nearby station or check the VBB planner.
      </Text>}
      {reply.status === 'ok' && <>
        <Text>From {reply.from?.name} to {reply.to?.name}. Times are Berlin time.</Text>
        {reply.trips.map((trip, i) => <Trip key={i} trip={trip} today={today} />)}
      </>}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(reply.attribution.url).catch(() => undefined)}>
        <Text style={s.source} testID="journey-attribution">{reply.attribution.label}</Text>
      </Pressable>
    </>}
    {!reply && !problem && <Text style={s.hint}>Connections come from VBB. You can also use the <Text style={s.inline} onPress={() => void Linking.openURL(plannerUrl).catch(() => undefined)}>VBB journey planner</Text>.</Text>}
  </View>;
}

const s = StyleSheet.create({
  retry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  box: { gap: 8, paddingTop: 4 },
  label: { fontSize: 15, fontWeight: '700', color: '#10162F' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  input: { flexGrow: 1, minWidth: 180, minHeight: 44, backgroundColor: '#F5F3FF', paddingHorizontal: 12, borderRadius: 8 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, backgroundColor: '#4325C9', borderRadius: 10 },
  buttonText: { color: '#FFFFFF', fontWeight: '700' },
  notice: { padding: 10, borderRadius: 8, backgroundColor: '#FFF7E0', color: '#5C4300' },
  trip: { gap: 6, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#DCD6F7' },
  tripTitle: { fontWeight: '800', color: '#10162F' },
  leg: { gap: 2, paddingLeft: 8, borderLeftWidth: 3, borderLeftColor: '#B9AEF0' },
  legTitle: { fontWeight: '700', color: '#10162F' },
  source: { color: '#4325C9', textDecorationLine: 'underline' },
  hint: { color: '#4A4F66' },
  inline: { color: '#4325C9', fontWeight: '700' },
});
