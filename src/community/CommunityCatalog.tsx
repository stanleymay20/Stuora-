import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../backend/supabase';
import { EditorialImage } from '../ui/EditorialImage';
import { EmployerPanel, EmployerBadge, VerifiedEmployerLabel, useVerifiedEmployerJobs } from './EmployerPanel';
import { ActivityComposer, ActivityResponse } from './ActivityActions';
import { useAuth } from '../account/AuthProvider';
import JourneyPlanner from '../transit/JourneyPlanner';
import { localeTag, useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';
import ExternalFeed from './ExternalFeed';
import { features } from '../backend/features';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { StudentOnlyBadge } from '../account/AudienceChoice';
import { useOnChanged, useRefreshOnReturn } from '../backend/dataEvents';

export type CommunityCategory = 'Trips' | 'Jobs' | 'Events';
type CommunityKind = 'trip' | 'job' | 'event';
type Detail = {
  destination?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  venue_name?: string | null;
  capacity?: number | null;
  company_name?: string | null;
  compensation_text?: string | null;
  workplace_mode?: string | null;
};
type Entry = {
  id: string;
  owner: string;
  title: string;
  description: string;
  city: string;
  price_cents: number;
  created_at: string;
  // Jobs, Trips and Events are published only after GISMATE moderators approve them.
  // Other students never receive pending or rejected posts; only their author does.
  review: 'pending' | 'approved' | 'rejected';
  /** Who can see it; drives the "verified students only" badge. */
  audience: string | null;
  details: Detail;
};

const KIND: Record<CommunityCategory, CommunityKind> = { Trips: 'trip', Jobs: 'job', Events: 'event' };
const DETAIL: Record<CommunityCategory, 'trip_details' | 'job_details' | 'event_details'> = {
  Trips: 'trip_details',
  Jobs: 'job_details',
  Events: 'event_details',
};
const MAX_PAGE = 24;
function safeLike(input: string) { return input.replace(/[\\%_]/g, '\\$&'); }
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
// Dates in the app language (German: "14.05.2027, 18:30"), always Berlin time.
function formatDate(value: string | null | undefined, locale: string, t: T) {
  if (!value) return t('community.dateMissing');
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(date)
    : t('community.dateInvalid');
}
function ReviewNotice({ review }: { review: Entry['review'] }) {
  const { t } = useLanguage();
  if (review === 'approved') return null;
  return <Text accessibilityRole="text" style={styles.reviewNotice}>
    {t(review === 'pending' ? 'community.pending' : 'community.rejected')}
  </Text>;
}
function normalize(row: Record<string, unknown>, table: 'trip_details' | 'job_details' | 'event_details'): Entry | null {
  if (typeof row.id !== 'string' || typeof row.title !== 'string' || typeof row.city !== 'string') return null;
  const candidate = row[table];
  const details = (Array.isArray(candidate) ? candidate[0] : candidate) as Detail | undefined | null;
  return {
    id: row.id,
    owner: typeof row.owner_id === 'string' ? row.owner_id : '',
    title: row.title,
    city: row.city,
    description: typeof row.description === 'string' ? row.description : '',
    price_cents: typeof row.price_cents === 'number' ? row.price_cents : 0,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
    review: row.review_status === 'pending' || row.review_status === 'rejected' ? row.review_status : 'approved',
    audience: typeof row.audience === 'string' ? row.audience : null,
    details: details || {},
  };
}

export default function CommunityCatalog({ category, search: searchInput, preferredCity = '', onSignIn, onHousing }: {
  category: CommunityCategory;
  search: string;
  preferredCity?: string;
  onHousing: () => void;
  onSignIn: () => void;
}) {
  const { session } = useAuth();
  const [showTransit, setShowTransit] = useState(false);
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const categoryName = t(`category.${category}` as MessageKey);
  const mode = (m: string) => ['onsite', 'hybrid', 'remote'].includes(m) ? t(`community.mode.${m}` as MessageKey) : m;
  const [plannerError, setPlannerError] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [pages, setPages] = useState(1);
  const [more, setMore] = useState(false);
  const [revision, setRevision] = useState(0);
  // U-15: server-checked, first page only, verified label only; re-query when one is lost.
  const verifiedJobs = useVerifiedEmployerJobs(category === 'Jobs' ? entries.map(entry => entry.id) : [],
    category === 'Jobs' && features.employerReview, () => setRevision(v => v + 1));
  useOnChanged('listings', () => setRevision(v => v + 1));
  useRefreshOnReturn(() => setRevision(v => v + 1));
  const [selected, setSelected] = useState<string | null>(null);
  const [cityOverride, setCity] = useState<string | null>(null);
  const cityInput = cityOverride ?? preferredCity;
  const search = useDebouncedValue(searchInput, 300);
  const city = useDebouncedValue(cityInput, 300);
  useEffect(() => { setPages(1); setSelected(null); }, [category, search, city]);

  // A background reload (same query; only `revision` changed: return to the app, a change event, a lost
  // employer label) keeps the current list until the new answer arrives. Emptying it made the employer
  // label checks restart twice per return and flashed an empty list (candidate #159 CI, 22 Dec).
  const loaded = useRef('');
  useEffect(() => {
    const ac = new AbortController();
    const requestKey = `${category}|${search}|${city}|${pages}`;
    const background = loaded.current === requestKey;
    if (!background) { setBusy(true); setEntries([]); }
    setError(false);
    const timeout = setTimeout(() => { if (!ac.signal.aborted) { setBusy(false); setError(true); ac.abort(); } }, 15000);
    const detail = DETAIL[category];
    const select = 'id,owner_id,title,description,city,price_cents,created_at,review_status,audience,' +
      detail + '(' + (category === 'Trips' ? 'destination,starts_at,ends_at,capacity' :
        category === 'Events' ? 'venue_name,starts_at,ends_at,capacity' :
          'company_name,compensation_text,workplace_mode') + ')';
    let query = (supabase.from('listings') as any).select(select)
      .eq('kind', KIND[category]).eq('status', 'active')
      .order('created_at', { ascending: false }).order('id')
      .range(0, MAX_PAGE * pages).abortSignal(ac.signal);
    if (search.trim()) query = query.ilike('title', `%${safeLike(search.trim())}%`);
    if (city.trim()) query = query.ilike('city', `%${safeLike(city.trim())}%`);
    void Promise.resolve(query).then((result: any) => {
      if (ac.signal.aborted) return;
      if (result.error) { setError(true); return; }
      const all = (Array.isArray(result.data) ? result.data : [])
        .map((value: Record<string, unknown>) => normalize(value, detail))
        .filter((value: Entry | null): value is Entry => value !== null);
      loaded.current = requestKey;
      setEntries(all.slice(0, pages * MAX_PAGE));
      setMore(all.length > pages * MAX_PAGE);
      setSelected(id => id && all.some((entry: Entry) => entry.id === id) ? id : null);
    }).catch(() => { if (!ac.signal.aborted) setError(true); }).finally(() => {
      clearTimeout(timeout);
      if (!ac.signal.aborted) setBusy(false);
    });
    return () => { clearTimeout(timeout); ac.abort(); };
  }, [category, search, city, pages, revision]);

  const action = (name: string, handler: () => void, variant: 'primary' | 'secondary' | 'quiet' = 'primary') => (
    <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={handler} style={({ pressed }) => [styles.action, variant === 'secondary' && styles.actionSecondary, variant === 'quiet' && styles.actionQuiet, pressed && styles.pressed]}>
      <Text style={[styles.actionText, variant === 'secondary' && styles.actionTextSecondary, variant === 'quiet' && styles.actionTextQuiet]}>{name}</Text>
    </Pressable>
  );
  const active = !busy && !error ? entries.find(entry => entry.id === selected) : undefined;
  const fields = (item: Entry) => (
    <View style={styles.meta}>
      {category === 'Jobs' ? <>
        <Text style={styles.detailMeta}>{item.details.company_name || t('community.noCompany')}</Text>
        <Text style={styles.detailMeta}>{item.details.compensation_text || t('community.noPay')}</Text>
        {item.details.workplace_mode ? <Text style={styles.detailMeta}>{t('community.workplace', { mode: mode(item.details.workplace_mode) })}</Text> : null}
      </> : <>
        <Text style={styles.detailMeta}>{category === 'Trips' ? item.details.destination || t('community.noDestination') : item.details.venue_name || t('community.noVenue')}</Text>
        <Text style={styles.detailMeta}>{t('community.start', { date: formatDate(item.details.starts_at, locale, t) })}</Text>
        {item.details.ends_at ? <Text style={styles.detailMeta}>{t('community.end', { date: formatDate(item.details.ends_at, locale, t) })}</Text> : null}
        {typeof item.details.capacity === 'number' ? <Text style={styles.detailMeta}>{t('community.capacity', { n: item.details.capacity })}</Text> : null}
      </>}
    </View>
  );

  if (active) return <View style={styles.panel}>
    {action(t('community.back', { category: categoryName }), () => setSelected(null), 'quiet')}
    <Text style={styles.title}>{active.title}</Text>
    <StudentOnlyBadge audience={active.audience} />
    <ReviewNotice review={active.review} />
    <Text style={styles.detailMeta}>{active.city}</Text>
    {category === 'Jobs' && features.employerReview ? <EmployerBadge key={active.id} listing={active.id} /> : null}
    {fields(active)}
    <Text style={styles.description}>{active.description || t('community.noDescription')}</Text>
    <ActivityResponse key={active.id} id={active.id} owner={active.owner} category={category} onSignIn={onSignIn}
      onClosed={() => { setSelected(null); setRevision(v => v + 1); }} />
  </View>;

  return <View style={styles.list}>
    {category === 'Trips' ? <View style={styles.info}>
      <Text style={styles.sectionTitle}>{t('community.trains')}</Text>
      {features.transitPlanner && session && <>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showTransit }}
          onPress={() => setShowTransit(v => !v)} style={styles.action}>
          <Text style={styles.actionText}>{language === 'de'
            ? showTransit ? 'VBB-Suche schließen' : 'Mit dem VBB planen · Berlin und Brandenburg'
            : showTransit ? 'Hide VBB planner' : 'Plan with VBB · Berlin and Brandenburg'}</Text>
        </Pressable>
        {showTransit && <JourneyPlanner key={session.user.id} destination="" editableDestination
          plannerUrl="https://www.vbb.de/fahrinfo/" de={language === 'de'} />}
      </>}
      <Pressable accessibilityRole="link" onPress={async () => {
        setPlannerError(false);
        try { await Linking.openURL('https://int.bahn.de/en'); }
        catch { setPlannerError(true); }
      }} style={styles.action}>
        <Text style={styles.actionText}>{t('community.db')}</Text>
      </Pressable>
      {plannerError ? <Text accessibilityRole="alert">{t('community.plannerFailed')}</Text> : null}
    </View> : null}
    {/* One compact city row; it starts from the city chosen in the top bar. */}
    <View style={styles.filterRow}>
      <TextInput value={cityInput} onChangeText={setCity} accessibilityLabel={t('community.cityLabel')} placeholder={t('community.cityPlaceholder')} placeholderTextColor="#646B80" style={styles.cityInput} />
      {cityInput.trim() ? action(t('community.clearCity'), () => setCity(''), 'quiet') : null}
    </View>
    {category !== 'Trips' ? features.externalFeeds
      ? <ExternalFeed kind={category === 'Jobs' ? 'jobs' : 'events'} city={city.trim()} search={search} refreshKey={revision} />
      : <View style={styles.info}><Text accessibilityRole="header" style={styles.sectionTitle}>{t(`community.external.${category === 'Jobs' ? 'Jobs' : 'Events'}` as MessageKey)}</Text><Text style={styles.muted}>{t('community.externalOff')}</Text></View> : null}
    <View style={styles.info}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{t(`community.live.${category}` as MessageKey)}</Text>
      {category === 'Jobs' && features.employerReview ? <EmployerPanel city={cityInput} onPublished={() => setRevision(v => v + 1)} /> : null}
      <ActivityComposer category={category} city={cityInput} onSignIn={onSignIn} onPublished={() => setRevision(v => v + 1)} />
    </View>
    {busy ? <ActivityIndicator accessibilityLabel={t(`community.loading.${category}` as MessageKey)} />
      : error ? <View style={styles.panel}>
        <Text accessibilityRole="alert">{t(`community.failed.${category}` as MessageKey)}</Text>
        {action(t('community.retry'), () => setRevision(v => v + 1), 'secondary')}
      </View>
      : !entries.length ? <View style={styles.empty}>
      <EditorialImage kind={category} style={styles.emptyPhoto} label={t(`community.image.${category}` as MessageKey)} />
      <Text style={styles.sectionTitle}>{t(`community.empty.${category}` as MessageKey)}</Text>
      <Text style={styles.muted}>{t(search.trim() || city.trim() ? 'community.emptyFiltered' : 'community.emptyAll')}</Text>
      {cityInput.trim() ? action(t('community.allCities'), () => setCity(''), 'secondary') : null}
      {action(t('community.housing'), onHousing, 'quiet')}
    </View> : <View style={styles.grid}>{entries.map(item =>
      <Pressable accessibilityRole="button" accessibilityLabel={t('community.view', { title: item.title })} key={item.id}
        onPress={() => setSelected(item.id)} style={styles.card}>
        <Text style={styles.title}>{item.title}</Text>
        <StudentOnlyBadge audience={item.audience} />
        {category === 'Jobs' ? <VerifiedEmployerLabel verified={verifiedJobs.verified.has(item.id)} community={verifiedJobs.community.has(item.id)} /> : null}
        <ReviewNotice review={item.review} />
        <Text style={styles.detailMeta}>{item.city}</Text>
        {fields(item)}
        <Text numberOfLines={2} style={styles.muted}>{item.description}</Text>
        <Text style={styles.link}>{t('community.viewDetails')}</Text>
      </Pressable>)}</View>}
    {!busy && !error && more ? action(t('community.more'), () => setPages(v => v + 1), 'secondary') : null}
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: 14 },
  reviewNotice: { alignSelf: 'flex-start', color: '#5B3A00', backgroundColor: '#FFF4D6', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 12, fontWeight: '700' },
  panel: { backgroundColor: '#FFFFFF', padding: 22, borderRadius: 18, borderWidth: 1, borderColor: '#E9EAF1', gap: 12 },
  info: { backgroundColor: '#FFFFFF', padding: 17, borderRadius: 18, borderWidth: 1, borderColor: '#E9EAF1', gap: 10, alignItems: 'flex-start' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  cityInput: { flexGrow: 1, flexBasis: 200, maxWidth: 360, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: '#D5D7E2', paddingHorizontal: 13, backgroundColor: '#FFFFFF', color: '#11162F', fontSize: 15 },
  empty: { padding: 25, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 18, alignItems: 'center', gap: 12 },
  emptyPhoto: { width: 222, height: 110, borderRadius: 16, backgroundColor: '#F4F1FF' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { flexGrow: 1, flexBasis: 245, maxWidth: 450, padding: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 18, gap: 8 },
  title: { color: '#11162F', fontSize: 18, fontWeight: '900' },
  sectionTitle: { color: '#11162F', fontSize: 16, fontWeight: '900' },
  description: { color: '#252B4A', fontSize: 14, lineHeight: 22 },
  detailMeta: { color: '#555C72', fontSize: 13, fontWeight: '600', lineHeight: 19 },
  meta: { gap: 4 },
  muted: { color: '#555C72', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  disclosure: { color: '#6245B1', fontSize: 12, backgroundColor: '#F1EDFF', borderRadius: 10, padding: 12, lineHeight: 18 },
  action: { backgroundColor: '#7048FF', minHeight: 44, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  actionSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5D7E2' },
  actionQuiet: { backgroundColor: 'transparent', paddingHorizontal: 8 },
  actionText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  actionTextSecondary: { color: '#11162F' },
  actionTextQuiet: { color: '#5B34E6' },
  pressed: { opacity: 0.72 },
  link: { color: '#5B34E6', fontWeight: '800', fontSize: 14 },
});
