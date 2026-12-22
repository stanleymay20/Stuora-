import ArrivalGuide from './src/ArrivalGuide';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import AccountPanel from './src/account/AccountPanel';
import ListingWorkspace from './src/listings/ListingWorkspace';
import MessageWorkspace from './src/messages/MessageWorkspace';
import PeopleDirectory from './src/people/PeopleDirectory';
import CommunityCatalog from './src/community/CommunityCatalog';
import GroupWorkspace from './src/groups/GroupWorkspace';
import StuoraBotOverlay from './src/ai/StuoraBotOverlay';
import FloatingStuoraBot from './src/ai/FloatingStuoraBot';
import { useAuth } from './src/account/AuthProvider';
import { useLanguage } from './src/i18n/LanguageProvider';
import type { MessageKey } from './src/i18n/messages';
import { LanguageSwitch } from './src/i18n/LanguageSwitch';
import StudentCatalogueGate from './src/account/StudentCatalogueGate';
import { catalogueAccess } from './src/account/studentAccess';
import { Icon, StuoraMark } from './src/ui/Brand';
import { EditorialImage } from './src/ui/EditorialImage';
import LegalPage, { LegalLinks, legalTitles, type LegalDocument } from './src/legal/LegalPage';
import { isPlausibleCity } from './src/ai/botCore';
import { features } from './src/backend/features';
import { cityAttribution, lookupCity, type CityCandidate, ServiceError } from './src/backend/externalData';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

type Tab = 'home' | 'explore' | 'create' | 'messages' | 'profile' | 'legal';
type Category = 'Housing' | 'Marketplace' | 'Trips' | 'Jobs' | 'Events' | 'People' | 'Groups';
type PostCategory = 'Housing' | 'Marketplace';
type Destination = { tab: Tab; category: Category; draftType: PostCategory; legal: LegalDocument };
const legalRoutes: LegalDocument[] = ['privacy', 'terms', 'imprint', 'safety', 'verification', 'moderation'];
const hasOwn = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);
const WEB_ROUTE_KEY = 'stuora';
const categoryRoutes: Record<string, Category> = {
  housing: 'Housing', marketplace: 'Marketplace', trips: 'Trips',
  jobs: 'Jobs', events: 'Events', people: 'People', groups: 'Groups',
};
function readWebDestination(): Destination {
  const fallback: Destination = { tab: 'home', category: 'Housing', draftType: 'Marketplace', legal: 'privacy' };
  if (Platform.OS !== 'web' || typeof window === 'undefined') return fallback;
  const route = new URLSearchParams(window.location.search).get(WEB_ROUTE_KEY)?.toLowerCase() ?? '';
  // Gen-3 audit: `in` also matched inherited keys such as ?stuora=constructor and crashed rendering.
  if (hasOwn(categoryRoutes, route)) return { ...fallback, tab: 'explore', category: categoryRoutes[route] };
  if ((legalRoutes as string[]).includes(route)) return { ...fallback, tab: 'legal', legal: route as LegalDocument };
  if (route === 'explore') return { ...fallback, tab: 'explore' };
  if (route === 'messages') return { ...fallback, tab: 'messages' };
  if (route === 'profile') return { ...fallback, tab: 'profile' };
  if (route === 'create-housing') return { ...fallback, tab: 'create', draftType: 'Housing' };
  if (route === 'create-marketplace' || route === 'create') return { ...fallback, tab: 'create' };
  return fallback;
}
function routeForDestination(tab: Tab, category: Category, draftType: PostCategory, legal: LegalDocument): string | null {
  if (tab === 'legal') return legal;
  if (tab === 'explore') return category.toLowerCase();
  if (tab === 'create') return draftType === 'Housing' ? 'create-housing' : 'create-marketplace';
  if (tab === 'profile' || tab === 'messages') return tab;
  return null;
}

const BRAND = {
  ink: '#11162F',
  inkSoft: '#252B4A',
  muted: '#555C72',
  subtle: '#646B80',
  line: '#E9EAF1',
  soft: '#FAFAFD',
  purple: '#7048FF',
  // Text on purpleSoft must reach WCAG AA 4.5:1; #7048FF on #EEE9FF is only 4.37:1.
  purpleText: '#5B34E6',
  purpleSoft: '#EEE9FF',
  cyan: '#22B7F1',
  green: '#1BA56F',
  greenSoft: '#EAF9F2',
  white: '#FFFFFF',
};

const categories: { name: Category }[] = [
  { name: 'Housing' },
  { name: 'Marketplace' },
  { name: 'Trips' },
  { name: 'Jobs' },
  { name: 'Events' },
  { name: 'People' },
  { name: 'Groups' },
];

// Three primary discovery spaces, following the professor's handwritten sketch.
// Every existing category remains accessible through its original URL and backend.
type HomeState = {
  account: string;
  previewCity: { Housing?: string; Marketplace?: string };
  tilesShown: boolean;
  homeCity: string;
  slowPreview: { Housing?: boolean; Marketplace?: boolean };
};
const freshHome = (account: string): HomeState => ({ account, previewCity: {}, tilesShown: false, homeCity: '', slowPreview: {} });
type DiscoverySection = { id: 'uni' | 'life' | 'business'; title: string; summary: string; categories: Category[] };
const discoverySections: DiscoverySection[] = [
  { id: 'uni', title: 'University', summary: 'University groups, classmates and study circles', categories: ['Groups'] },
  { id: 'life', title: 'Student Life', summary: 'People, events, trips and housing beyond the classroom', categories: ['People', 'Events', 'Trips', 'Housing'] },
  { id: 'business', title: 'Careers & Marketplace', summary: 'Student jobs, employer vacancies and the marketplace', categories: ['Marketplace', 'Jobs'] },
];
function discoverySectionFor(category: Category): DiscoverySection {
  return discoverySections.find(section => section.categories.includes(category)) ?? discoverySections[0];
}

function BrandMark({ compact = false, small = false }: { compact?: boolean; small?: boolean }) {
  return (
    <View style={styles.brandRow}>
      <StuoraMark size={compact ? 30 : 40} />
      {!compact && <Text style={[styles.brandName, small && styles.brandNameSmall]}>GISMATE</Text>}
    </View>
  );
}

function Pill({ children, active = false }: { children: React.ReactNode; active?: boolean }) {
  return (
    <View style={[styles.pill, active && styles.pillActive]}>
      <Text style={[styles.pillText, active && styles.pillTextActive]}>{children}</Text>
    </View>
  );
}

function CategoryTile({ item, onPress, grouped = false, pair = false }: { item: (typeof categories)[number]; onPress: () => void; grouped?: boolean; pair?: boolean }) {
  const { width } = useWindowDimensions();
  const { t } = useLanguage();
  const name = t(`category.${item.name}`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('category.browse', { name })}
      onPress={onPress}
      style={({ pressed }) => [styles.categoryTile, width < 360 && styles.categoryTileNarrow, width >= 960 && styles.categoryTileDesktop, grouped && styles.categoryTileGrouped, pair && styles.categoryTileGroupedPair, pressed && styles.pressed]}
    >
      <View style={styles.categoryArtWrap}>
        <EditorialImage kind={item.name === 'Groups' ? 'Community' : item.name} style={styles.categoryPhoto} label={t('category.image', { name })} />
      </View>
      <Text style={styles.categoryName}>{name}</Text>
    </Pressable>
  );
}

function DiscoverySectionPanel({ section, onOpen, desktop }: { section: DiscoverySection; onOpen: (category: Category) => void; desktop: boolean }) {
  const { t } = useLanguage();
  return (
    <View testID={`section-${section.id}`} style={[styles.discoverySectionPanel, desktop && styles.discoverySectionPanelDesktop]}>
      <View style={styles.discoverySectionHeader}>
        <View style={styles.discoverySectionIcon}><Icon name={section.id} size={22} color={BRAND.purpleText} /></View>
        <View style={styles.discoverySectionHeading}>
          <Text style={styles.discoverySectionTitle}>{t(`section.${section.id}`)}</Text>
          <Text style={styles.discoverySectionSummary}>{t(`section.${section.id}.summary`)}</Text>
        </View>
      </View>
      <View style={styles.discoverySectionCategories}>
        {section.categories.map(categoryName => {
          const item = categories.find(candidate => candidate.name === categoryName);
          return item ? <CategoryTile key={categoryName} item={item} grouped pair={section.categories.length === 4} onPress={() => onOpen(categoryName)} /> : null;
        })}
      </View>
    </View>
  );
}

function SearchField({ value, onChangeText, placeholder, onSubmit, onClear, clearLabel, label }: { value: string; onChangeText: (value: string) => void; placeholder: string; onSubmit?: () => void; onClear?: () => void; clearLabel?: string; label?: string }) {
  const { t } = useLanguage();
  return (
    <View style={styles.searchBox}>
      <Icon name="search" size={20} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        accessibilityLabel={label ?? placeholder}
        placeholderTextColor="#646B80"
        returnKeyType="search"
        style={styles.searchInput}
      />
      {value.trim() && onClear ? (
        <Pressable accessibilityRole="button" accessibilityLabel={clearLabel || t('shell.clearSearch')} onPress={onClear} style={({ pressed }) => [styles.searchClear, pressed && styles.pressed]}>
          <Text style={styles.searchClearText}>{t('shell.clear')}</Text>
        </Pressable>
      ) : null}
      {onSubmit ? (
        <Pressable accessibilityRole="button" accessibilityLabel={label ?? placeholder} onPress={onSubmit} style={({ pressed }) => [styles.searchSubmit, pressed && styles.pressed]}>
          <Text style={styles.searchSubmitText}>{t('shell.search')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function App({ onOpenSavings }: { onOpenSavings: () => void }) {
  const { t, language } = useLanguage();
  const { session, profile, profileLoading, initializing } = useAuth();
  // Member-posted listings, photos and groups are for signed-in, confirmed members.
  const access = catalogueAccess(session);
  const { width, height } = useWindowDimensions();
  // 768 px: portrait iPads get the wide layout instead of a stretched phone layout.
  const isDesktop = width >= 768;
  // U-04: on desktop the assistant launcher gets its own gutter on Home and Explore, so it never
  // covers content. Below 1280 px it uses the compact 56 px button to keep the gutter small.
  const compactBot = isDesktop && width < 1280;
  const botGutter = (() => {
    if (!isDesktop) return 0;
    // The page is centred at up to 1440 px (pageDesktop); the free margin on each side counts.
    const margin = Math.max(0, (width - 1440) / 2);
    return Math.max(36, (compactBot ? 56 : 106) + 20 + 12 - margin);
  })();
  const isTablet = isDesktop && width < 1100;
  const [initialWebDestination] = useState(readWebDestination);
  const [tab, setTab] = useState<Tab>(initialWebDestination.tab);
  const [category, setCategory] = useState<Category>(initialWebDestination.category);
  const [search, setSearch] = useState('');
  const [homeSearchCategory, setHomeSearchCategory] = useState<Exclude<Category, 'Groups'>>('Housing');
  const [botOpen, setBotOpen] = useState(false);
  const cityStorageKey = 'stuora.selected-city.' + (session?.user.id ?? 'guest');
  const citySelectionVersion = useRef(0);
  // Each value below belongs to one account. A value read or set for another account (also one that
  // arrives late, after a switch) is never used: App stays mounted across sign-in, sign-out and deletion.
  const [cityPreferenceFor, setCityPreferenceFor] = useState({ key: '', value: '' });
  const cityPreference = cityPreferenceFor.key === cityStorageKey ? cityPreferenceFor.value : '';
  const [cityReadFor, setCityReadFor] = useState('');
  const [cityPickerOpen, setCityPickerOpen] = useState(false);
  const [cityDraft, setCityDraft] = useState('');
  const [cityError, setCityError] = useState<{ key: MessageKey } | { raw: string } | null>(null);
  const ownProfile = profile && profile.id === session?.user.id ? profile : null;
  const profileCity = ownProfile?.city?.trim() ?? '';
  const preferredCity = cityPreference === '__all__' ? '' : (cityPreference || profileCity);
  useEffect(() => {
    // Only store a coarse city preference. No location permission, IP or GPS inference.
    let alive = true;
    const readVersion = ++citySelectionVersion.current;
    void AsyncStorage.getItem(cityStorageKey)
      .then(value => {
        if (alive && readVersion === citySelectionVersion.current && value && (value === '__all__' || (value.length <= 120 && value.length >= 2))) {
          setCityPreferenceFor({ key: cityStorageKey, value });
        }
      })
      .catch(() => { /* A storage failure leaves profile city or All cities available. */ })
      .finally(() => { if (alive) setCityReadFor(cityStorageKey); });
    return () => { alive = false; };
  }, [cityStorageKey]);
  // The category tiles appear once everything above them has its final height. Otherwise they jump while the
  // saved sign-in, the profile city and the two previews load, and a tap lands where the tile just was.
  // Once the tiles are shown nothing above them may change height by itself any more: the previews keep
  // the city they started with (a city the student chooses still applies), and a preview still loading
  // after 4 seconds gives way to a one-line note of fixed size. This state is held per account and starts
  // afresh for every account (guest included); an update meant for another account is dropped.
  const homeAccount = session?.user.id ?? 'guest';
  const currentHomeAccount = useRef(homeAccount);
  currentHomeAccount.current = homeAccount;
  const [homeState, setHomeState] = useState<HomeState>(() => freshHome(homeAccount));
  const home = homeState.account === homeAccount ? homeState : freshHome(homeAccount);
  const { previewCity, tilesShown, homeCity, slowPreview } = home;
  const updateHome = useCallback((account: string, change: (now: HomeState) => Partial<HomeState>) => {
    if (account !== currentHomeAccount.current) return;
    setHomeState(seen => { const base = seen.account === account ? seen : freshHome(account); return { ...base, ...change(base) }; });
  }, []);
  useEffect(() => { if (!tilesShown && homeCity !== preferredCity) updateHome(homeAccount, now => now.tilesShown ? {} : { homeCity: preferredCity }); }, [preferredCity, tilesShown, homeCity, homeAccount, updateHome]);
  const homeSettled = !initializing && (access !== 'member'
    || (!profileLoading && !(profile && !ownProfile) && cityReadFor === cityStorageKey && homeCity === preferredCity && previewCity.Housing === homeCity && previewCity.Marketplace === homeCity));
  useEffect(() => { if (homeSettled && !tilesShown) updateHome(homeAccount, () => ({ tilesShown: true })); }, [homeSettled, tilesShown, homeAccount, updateHome]);
  useEffect(() => {
    const account = homeAccount;
    const timer = setTimeout(() => updateHome(account, now => now.tilesShown ? {} : {
      slowPreview: { Housing: now.previewCity.Housing !== now.homeCity, Marketplace: now.previewCity.Marketplace !== now.homeCity },
      tilesShown: true,
    }), 4000);
    return () => clearTimeout(timer);
  }, [homeAccount, updateHome]);
  const showCityPicker = () => { setCityDraft(preferredCity); setCityError(null); setCityCandidates(null); setCityPickerOpen(true); };
  const setSelectedCity = (city: string) => {
    citySelectionVersion.current += 1;
    setCityPreferenceFor({ key: cityStorageKey, value: city });
    // The student's own choice: the previews load again for it.
    updateHome(homeAccount, () => ({ homeCity: city === '__all__' ? '' : city, slowPreview: {} }));
    setCityPickerOpen(false);
    void AsyncStorage.setItem(cityStorageKey, city).catch(() => {
      // Preference remains valid for this session even if device storage is unavailable.
    });
  };
  const [cityCandidates, setCityCandidates] = useState<CityCandidate[] | null>(null);
  const [citySource, setCitySource] = useState(() => cityAttribution(null));
  const [cityChecking, setCityChecking] = useState(false);
  const saveCity = () => {
    const city = cityDraft.trim().replace(/\s+/g, ' ');
    // Gen-3 audit D-16: the picker and GISMATE Bot share one plausibility rule.
    if (city.length > 80 || !isPlausibleCity(city)) {
      setCityError({ key: 'shell.cityInvalid' });
      return;
    }
    setSelectedCity(city);
  };
  const checkCity = async () => {
    const city = cityDraft.trim().replace(/\s+/g, ' ');
    if (!isPlausibleCity(city)) { setCityError({ key: 'shell.cityInvalid' }); return; }
    setCityChecking(true); setCityError(null); setCityCandidates(null);
    try {
      const reply = await lookupCity(city);
      setCityCandidates(reply.candidates);
      setCitySource(cityAttribution(reply.attribution));
      if (!reply.candidates.length) setCityError({ key: 'shell.cityNone' });
    } catch (error) {
      // Known codes are translated; any other server text is shown as received.
      setCityError(error instanceof ServiceError && error.code === 'AUTH' ? { key: 'shell.citySignIn' }
        : error instanceof ServiceError && error.code === 'STUDENT_REQUIRED' ? { key: 'shell.cityMembers' }
        : error instanceof ServiceError && error.code === 'NO_RESPONSE' ? { key: 'shell.cityOffline' }
        : error instanceof ServiceError ? { raw: error.message } : { key: 'shell.cityUnavailable' });
    } finally { setCityChecking(false); }
  };
  const [draftType, setDraftType] = useState<PostCategory>(initialWebDestination.draftType);
  const [legalDocument, setLegalDocument] = useState<LegalDocument>(initialWebDestination.legal);
  const openLegal = (doc: LegalDocument) => { setLegalDocument(doc); setTab('legal'); };
  const popstatePending = useRef(false);
  const exploreScrollRef = useRef<ScrollView>(null);
  const [popstateRevision, setPopstateRevision] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onBackOrForward = () => {
      popstatePending.current = true;
      const route = readWebDestination();
      setTab(route.tab);
      setCategory(route.category);
      setDraftType(route.draftType);
      setLegalDocument(route.legal);
      setSearch('');
      setPopstateRevision(value => value + 1);
    };
    window.addEventListener('popstate', onBackOrForward);
    return () => window.removeEventListener('popstate', onBackOrForward);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (popstatePending.current) {
      popstatePending.current = false;
      return;
    }
    const next = routeForDestination(tab, category, draftType, legalDocument);
    const url = new URL(window.location.href);
    if (url.searchParams.get(WEB_ROUTE_KEY) === next) return;
    if (next) url.searchParams.set(WEB_ROUTE_KEY, next);
    else url.searchParams.delete(WEB_ROUTE_KEY);
    // Preserve existing callback parameters and hash for Supabase Auth.
    window.history.pushState(null, '', url.pathname + url.search + url.hash);
  }, [tab, category, draftType, legalDocument, popstateRevision]);
  const [preferredConversationId, setPreferredConversationId] = useState<string | null>(null);

  useEffect(() => { exploreScrollRef.current?.scrollTo({ y: 0, animated: false }); }, [category]);

  // Native back navigation (Android hardware back, also used by in-app back controls).
  // The web build keeps using browser history above.
  type Place = { tab: Tab; category: Category; draftType: PostCategory; legal: LegalDocument };
  const history = useRef<Place[]>([]);
  const lastPlace = useRef<Place>({ tab, category, draftType, legal: legalDocument });
  const restoring = useRef(false);
  useEffect(() => {
    const next: Place = { tab, category, draftType, legal: legalDocument };
    const prev = lastPlace.current;
    const changed = prev.tab !== next.tab || (next.tab === 'explore' && prev.category !== next.category) || (next.tab === 'legal' && prev.legal !== next.legal) || (next.tab === 'create' && prev.draftType !== next.draftType);
    if (changed && !restoring.current) history.current = [...history.current.slice(-19), prev];
    restoring.current = false;
    lastPlace.current = next;
  }, [tab, category, draftType, legalDocument]);
  const goBack = useCallback((): boolean => {
    if (botOpen) { setBotOpen(false); return true; }
    const prev = history.current.pop();
    if (prev) {
      restoring.current = true;
      setTab(prev.tab); setCategory(prev.category); setDraftType(prev.draftType); setLegalDocument(prev.legal); setSearch('');
      return true;
    }
    if (tab !== 'home') { setTab('home'); return true; }
    return false;
  }, [botOpen, tab]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  }, [goBack]);

  // The floating GISMATE Bot steps aside while the student scrolls down through content.
  const [botTucked, setBotTucked] = useState(false);
  const lastScrollY = useRef(0);
  const onContentScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    const delta = y - lastScrollY.current;
    if (y < 80) setBotTucked(false);
    else if (delta > 6) setBotTucked(true);
    else if (delta < -6) setBotTucked(false);
    lastScrollY.current = y;
  }, []);
  useEffect(() => { setBotTucked(false); lastScrollY.current = 0; }, [tab, category]);
  const openListingConversation = (conversationId: string) => { setPreferredConversationId(conversationId); setTab('messages'); };

  const categoryCopy = (c: Category) => t(`shell.copy.${c}` as MessageKey);
  const categoryName = (c: Category) => t(`category.${c}` as MessageKey);
  // Listing searches have their own wording per category (German nouns differ).
  const searchListings = (c: Category) => c === 'People' ? t('shell.searchPeople') : t(`shell.searchListings.${c}` as MessageKey);

  // Browser tabs, history entries and screen readers need to know which page this is.
  const pageName = tab === 'home' ? '' : tab === 'explore' ? categoryName(category) : tab === 'create' ? t('shell.createTitle')
    : tab === 'messages' ? t('nav.messages') : tab === 'legal' ? legalTitles(language)[legalDocument] : t('nav.you');
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.title = pageName ? `${pageName} · GISMATE` : 'GISMATE';
  }, [pageName]);

  // The launcher is unmounted while the Bot is open, so return keyboard focus to it by hand.
  const botWasOpen = useRef(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    if (botOpen) { botWasOpen.current = true; return; }
    if (!botWasOpen.current) return;
    botWasOpen.current = false;
    const timer = setTimeout(() => {
      if (document.activeElement === document.body) (document.querySelector('[data-testid="floating-stuora-bot"]') as HTMLElement | null)?.focus();
    }, 350);
    return () => clearTimeout(timer);
  }, [botOpen]);

  const goToCategory = (next: Category) => {
    setCategory(next);
    setSearch('');
    setTab('explore');
  };

  const startListing = (next: 'Housing' | 'Marketplace') => {
    setDraftType(next);
    setTab('create');
  };

  const bottomNav: { key: Tab; label: string; icon: string }[] = [
    { key: 'home', label: t('nav.home'), icon: '⌂' },
    { key: 'explore', label: t('nav.explore'), icon: '⌕' },
    { key: 'create', label: t('nav.create'), icon: '+' },
    { key: 'messages', label: t('nav.messages'), icon: '◫' },
    { key: 'profile', label: t('nav.you'), icon: '○' },
  ];

  const desktopNav: { key: Tab; label: string; icon: string }[] = [
    { key: 'home', label: t('nav.home'), icon: 'home' },
    { key: 'explore', label: t('nav.explore'), icon: 'search' },
    { key: 'messages', label: t('nav.messages'), icon: 'messages' },
    { key: 'profile', label: t('nav.you'), icon: 'profile' },
  ];

  const content = (
    <KeyboardAvoidingView role="main" style={styles.contentFrame} behavior={Platform.OS === 'ios' ? 'padding' : undefined} enabled={Platform.OS === 'ios'}>
      {tab === 'home' && (
        <ScrollView testID="home-scroll" style={styles.pageScroll} contentContainerStyle={[styles.page, isDesktop && styles.pageDesktop, isDesktop && { paddingRight: botGutter }]} showsVerticalScrollIndicator={true} onScroll={onContentScroll} scrollEventThrottle={64} keyboardShouldPersistTaps="handled">
          {/* Phones: the top bar has no room, so the language switch leads each page (Home, Explore, You). */}
          {!isDesktop && <View style={styles.mobileLanguageRow}><LanguageSwitch /></View>}
          <View style={[styles.hero, isDesktop ? styles.heroDesktop : styles.heroMobile, width < 360 && styles.heroNarrow]}>
            {/* Global student platform: never imply a particular city when none was selected. */}
            <View pointerEvents="none" style={styles.heroOrbOne} />
            <View pointerEvents="none" style={styles.heroOrbTwo} />
            {width >= 1280 ? (
              <EditorialImage kind="Community" style={styles.heroCommunityPhoto} label={t('shell.heroImage')} />
            ) : null}
            <View style={styles.heroCopy}>
              <Text style={styles.eyebrow}>{t('shell.eyebrow')}</Text>
              <Text accessibilityRole="header" aria-level={1} style={[styles.heroTitle, isDesktop ? styles.heroTitleDesktop : styles.heroTitleMobile, width < 360 && styles.heroTitleNarrow]}>{t(isDesktop ? 'shell.heroDesktop' : 'shell.heroMobile')}</Text>
              <Text style={styles.heroText}>{t('shell.heroText')}</Text>
              {access === 'member' ? (
                <View style={styles.heroSearchWrap}>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow} role="group" accessibilityLabel={t('shell.chooseSearch')}>
                    {(['Housing','Marketplace','Events','Trips','Jobs','People'] as const).map(item => <Pressable key={item} accessibilityRole="button" accessibilityLabel={t('shell.searchIn', { category: categoryName(item) })} accessibilityState={{selected: homeSearchCategory === item}} onPress={() => setHomeSearchCategory(item)} style={({ pressed }) => [styles.pillHit, pressed && styles.pressed]}><Pill active={homeSearchCategory === item}>{categoryName(item)}</Pill></Pressable>)}
                  </ScrollView>
                  <SearchField value={search} onChangeText={setSearch} label={searchListings(homeSearchCategory)} placeholder={homeSearchCategory === 'People' ? t('shell.searchPeoplePlaceholder') : t(`shell.searchListingsPlaceholder.${homeSearchCategory}` as MessageKey)} onSubmit={() => { setCategory(homeSearchCategory); setTab('explore'); }} />
                </View>
              ) : (
                <Pressable accessibilityRole="button" accessibilityLabel={t('shell.signIn')} onPress={() => setTab('profile')} style={({ pressed }) => [styles.heroSignIn, pressed && styles.pressed]}>
                  <Text style={styles.heroSignInText}>{t('shell.signIn')}</Text>
                </Pressable>
              )}
            </View>
          </View>

          {/* Signed-in students see real listings before the category tiles. */}
          {access === 'member' ? <>
          <View style={styles.sectionHeaderInline}><Text accessibilityRole="header" aria-level={2} style={styles.sectionTitle}>{t('shell.communityHousing')}</Text><Pressable accessibilityRole="button" accessibilityLabel={t('shell.seeAllHousing')} onPress={() => goToCategory('Housing')} style={styles.seeAllHitArea}><Text style={styles.linkText}>{t('shell.seeAll')}</Text></Pressable></View>
          {slowPreview.Housing ? <Text accessibilityRole="text" style={styles.slowPreview}>{t('home.previewSlow')}</Text> : <ListingWorkspace key={`home-${session?.user.id ?? 'public'}`} category="Housing" preferredCity={homeCity} preview onSettled={city => updateHome(homeAccount, now => ({ previewCity: { ...now.previewCity, Housing: city } }))} onAccount={() => setTab('profile')} onMessage={openListingConversation} onCreate={() => startListing('Housing')} />}

          <View style={styles.sectionHeaderInline}><Text accessibilityRole="header" aria-level={2} style={styles.sectionTitle}>{categoryName('Marketplace')}</Text><Pressable accessibilityRole="button" accessibilityLabel={t('shell.seeAllMarketplace')} onPress={() => goToCategory('Marketplace')} style={styles.seeAllHitArea}><Text style={styles.linkText}>{t('shell.seeAll')}</Text></Pressable></View>
          {slowPreview.Marketplace ? <Text accessibilityRole="text" style={styles.slowPreview}>{t('home.previewSlow')}</Text> : <ListingWorkspace key={`home-market-${session?.user.id ?? 'public'}`} category="Marketplace" preferredCity={homeCity} preview onSettled={city => updateHome(homeAccount, now => ({ previewCity: { ...now.previewCity, Marketplace: city } }))} onAccount={() => setTab('profile')} onMessage={openListingConversation} onCreate={() => startListing('Marketplace')} />}
          </> : null}
          <ArrivalGuide key={access === 'member' ? `student-${session?.user.id}` : 'guest'} studentId={access === 'member' ? session?.user.id : undefined} onSignIn={() => setTab('profile')} />
          {tilesShown ? <>
          <View style={styles.sectionHeader}>
            <Text accessibilityRole="header" aria-level={2} style={styles.sectionTitle}>{t('home.browseByCategory')}</Text>
            <Text style={styles.sectionHint}>{t('home.threeSpaces')}</Text>
          </View>
          <View testID="three-discovery-sections" style={styles.discoverySections}>
            {discoverySections.map(section => <DiscoverySectionPanel key={section.id} section={section} desktop={isDesktop} onOpen={goToCategory} />)}
          </View>
          </> : <ActivityIndicator accessibilityLabel={t('home.loadingCategories')} />}
          {access !== 'member' ? <StudentCatalogueGate access={access} onAccount={() => setTab('profile')} /> : null}
          <LegalLinks onNavigate={openLegal} />
        </ScrollView>
      )}

      {tab === 'explore' && (
        <ScrollView ref={exploreScrollRef} testID="explore-scroll" style={styles.pageScroll} contentContainerStyle={[styles.page, isDesktop && styles.pageDesktop, isDesktop && { paddingRight: botGutter }]} showsVerticalScrollIndicator={true} onScroll={onContentScroll} scrollEventThrottle={64} keyboardShouldPersistTaps="handled">
          {!isDesktop && <View style={styles.mobileLanguageRow}><LanguageSwitch /></View>}
          <View style={[styles.categorySpotlight, !isDesktop && styles.categorySpotlightMobile]}>
            <View style={styles.categorySpotlightText}>
              <Text style={styles.spotlightEyebrow}>GISMATE / {categoryName(category).toLocaleUpperCase(language === 'de' ? 'de-DE' : 'en-GB')}</Text>
              <Text accessibilityRole="header" aria-level={1} style={[styles.pageTitle, !isDesktop && styles.pageTitleMobile]}>{categoryName(category)}</Text>
              <Text style={styles.pageSubtitle}>{categoryCopy(category)}</Text>
              {(category === 'Housing' || category === 'Marketplace') ? (
                <Text style={styles.spotlightPostingNote}>{t('shell.freeToPost')}</Text>
              ) : null}
            </View>
            {isDesktop ? <EditorialImage kind={category === 'Groups' ? 'Community' : category} style={styles.categorySpotlightPhoto} label={t('shell.categoryImage', { category: categoryName(category) })} /> : null}
          </View>
          <View testID="discovery-section-switcher" style={styles.discoverySectionSwitcher}>
            {discoverySections.map(section => (
              <Pressable key={section.id} accessibilityRole="button" accessibilityLabel={t('section.open', { name: t(`section.${section.id}`) })}
                accessibilityState={{ selected: discoverySectionFor(category).id === section.id }}
                onPress={() => goToCategory(section.categories[0])}
                style={[styles.discoverySectionSwitch, discoverySectionFor(category).id === section.id && styles.discoverySectionSwitchActive]}>
                <Icon name={section.id} size={18} color={discoverySectionFor(category).id === section.id ? BRAND.purpleText : BRAND.muted} />
                <Text style={[styles.discoverySectionSwitchLabel, discoverySectionFor(category).id === section.id && styles.discoverySectionSwitchLabelActive]}>{t(`section.${section.id}`)}</Text>
              </Pressable>
            ))}
          </View>
          {/* Only the categories of the chosen section, so the two rows never disagree. */}
          {discoverySectionFor(category).categories.length > 1 ? (
            <View style={styles.wrapRow}>
              {discoverySectionFor(category).categories.map((name) => (
                <Pressable accessibilityRole="button" accessibilityLabel={t('category.browse', { name: t(`category.${name}`) })} accessibilityState={{ selected: category === name }} key={name} onPress={() => { setCategory(name); setSearch(''); }} style={({ pressed }) => [styles.pillHit, pressed && styles.pressed]}>
                  <Pill active={category === name}>{t(`category.${name}`)}</Pill>
                </Pressable>
              ))}
            </View>
          ) : null}
          {category !== 'Groups' && access === 'member' ? (
            <View style={styles.exploreSearchPanel}>
              <SearchField value={search} onChangeText={setSearch} onClear={() => setSearch('')} clearLabel={t('shell.clearCategorySearch', { category: categoryName(category) })} label={searchListings(category)} placeholder={t(`shell.searchShort.${category}` as MessageKey)} />
            </View>
          ) : null}
          {access !== 'member' ? <StudentCatalogueGate access={access} onAccount={() => setTab('profile')} /> : category === 'Housing' || category === 'Marketplace' ? <ListingWorkspace key={`${category}-${session?.user.id ?? 'public'}`} category={category} preferredCity={preferredCity} search={search} onAccount={() => setTab('profile')} onMessage={openListingConversation} onCreate={() => startListing(category)} onClearSearch={() => setSearch('')} /> : category === 'People' ? <PeopleDirectory key={session?.user.id ?? 'public'} search={search} onAccount={() => setTab('profile')} /> : category === 'Groups' ? <GroupWorkspace key={session?.user.id ?? 'public'} onAccount={() => setTab('profile')} /> : <CommunityCatalog key={category + (session?.user.id ?? 'public')} onSignIn={() => setTab('profile')} category={category} search={search} preferredCity={preferredCity} onHousing={() => goToCategory('Housing')} />}
        </ScrollView>
      )}

      {tab === 'create' && (
        <ScrollView testID="create-scroll" style={styles.pageScroll} contentContainerStyle={[styles.page, styles.formPage]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <View style={styles.formCard}>
            <View style={styles.formHeader}>
              <View style={styles.formIcon}><Icon name="plus" color={BRAND.purple} size={26} /></View>
              <View style={styles.formHeaderCopy}>
                <Text accessibilityRole="header" aria-level={1} style={[styles.pageTitle, !isDesktop && styles.pageTitleMobile]}>{t('shell.createTitle')}</Text>
                <Text style={styles.pageSubtitle}>{t('shell.createFree')}</Text>
              </View>
            </View>
            <Text style={styles.formLabel}>{t('shell.postListing')}</Text>
            <View style={styles.wrapRow}>
              {(['Housing', 'Marketplace'] as const).map((name) => (
                <Pressable accessibilityRole="button" accessibilityLabel={t('shell.post', { category: categoryName(name) })} accessibilityState={{ selected: draftType === name }} key={name} onPress={() => setDraftType(name)} style={({ pressed }) => [styles.pillHit, pressed && styles.pressed]}>
                  <Pill active={draftType === name}>{categoryName(name)}</Pill>
                </Pressable>
              ))}
            </View>
            <ListingWorkspace key={`${draftType}-${session?.user.id ?? 'public'}`} category={draftType} mode="create" onAccount={() => setTab('profile')} onMessage={openListingConversation} />
            {access === 'member' ? <>
              <Text style={styles.formLabel}>{t('shell.startActivity')}</Text>
              <Text style={styles.noteText}>{t('shell.activityInfo')}</Text>
              <View style={styles.wrapRow}>
                {(['Events', 'Trips', 'Jobs', 'Groups'] as const).map((name) => (
                  <Pressable accessibilityRole="button" accessibilityLabel={t('shell.post', { category: categoryName(name) })} key={name} onPress={() => goToCategory(name)} style={({ pressed }) => [styles.pillHit, pressed && styles.pressed]}>
                    <Pill>{categoryName(name)} →</Pill>
                  </Pressable>
                ))}
              </View>
            </> : null}
          </View>
        </ScrollView>
      )}

      {tab === 'messages' && <MessageWorkspace key={session?.user.id ?? 'public'} onAccount={() => setTab('profile')} preferredConversationId={preferredConversationId} />}

      {tab === 'profile' && (
        <ScrollView testID="profile-scroll" style={styles.pageScroll} contentContainerStyle={[styles.page, styles.profilePage]} showsVerticalScrollIndicator={true} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          {!isDesktop && <View style={styles.mobileLanguageRow}><LanguageSwitch /></View>}
          <AccountPanel onLegal={openLegal} />
        </ScrollView>
      )}

      {tab === 'legal' && (
        <ScrollView testID="legal-scroll" style={styles.pageScroll} contentContainerStyle={[styles.page, styles.profilePage]} showsVerticalScrollIndicator={true}>
          <LegalPage document={legalDocument} onNavigate={openLegal} />
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );

  return (
    <SafeAreaView style={Platform.OS === 'web' ? [styles.safeArea, { height }] : styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={BRAND.white} />
      <View style={styles.appShell}>
        {isDesktop ? (
          <View style={styles.desktopShell}>
            <View style={[styles.desktopNavigation, isTablet && styles.desktopNavigationTablet]}>
              <BrandMark compact={isTablet} />
              <View role="navigation" style={styles.desktopNavLinks}>
                {desktopNav.map(item => (
                  <Pressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityLabel={item.key === 'profile' ? t('nav.openProfile') : t('nav.open', { name: item.label })}
                    accessibilityState={{ selected: tab === item.key }}
                    onPress={() => setTab(item.key)}
                    style={({ pressed }) => [styles.desktopNavItem, isTablet && styles.desktopNavItemTablet, tab === item.key && styles.desktopNavItemActive, pressed && styles.pressed]}
                  >
                    <Icon name={item.icon} size={19} color={tab === item.key ? BRAND.purple : BRAND.muted} />
                    <Text style={[styles.desktopNavText, tab === item.key && styles.desktopNavTextActive]}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.desktopTopActions}>
                <LanguageSwitch compact={isTablet} />
                <Pressable accessibilityRole="button" accessibilityLabel={t('nav.chooseCity')} onPress={showCityPicker}
                  style={({ pressed }) => [styles.locationChip, pressed && styles.pressed]}>
                  <Text style={styles.locationChipText} numberOfLines={1}>{preferredCity || t('nav.allCities')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={t('nav.openSavings')} onPress={onOpenSavings} style={({ pressed }) => [styles.savingsNav, pressed && styles.pressed]}>
                  <Text style={styles.savingsNavIcon}>€</Text>
                  <Text style={styles.savingsNavText}>{isTablet ? t('nav.savings') : t('nav.studentSavings')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={t('nav.createListing')} onPress={() => setTab('create')} style={[styles.desktopCreate, tab === 'create' && styles.desktopCreateActive]}>
                  <Icon name="plus" size={18} color={BRAND.white} />
                  {isTablet ? null : <Text style={styles.desktopCreateText}>{t('nav.create')}</Text>}
                </Pressable>
              </View>
            </View>
            <View style={styles.desktopMain}>{content}</View>
          </View>
        ) : (
          <>
            <View style={styles.mobileTopBar}><BrandMark compact={width < 390} small={width < 430} /><View style={styles.mobileTopActions}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('nav.chooseCity')} onPress={showCityPicker}
                style={({ pressed }) => [styles.locationChipMobile, pressed && styles.pressed]}>
                <Text style={styles.locationChipText} numberOfLines={1}>{preferredCity || t('nav.allCities')}</Text>
              </Pressable><Pressable accessibilityRole="button" accessibilityLabel={t('nav.openSavings')} onPress={onOpenSavings} style={({ pressed }) => [styles.mobileSavings, pressed && styles.pressed]}><Text style={styles.mobileSavingsText}>€ {t('nav.savings')}</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel={t('nav.openAccount')} onPress={() => setTab('profile')} style={styles.miniAvatar}><Icon name="profile" color="#FFFFFF" size={22} /></Pressable></View></View>
            {content}
            <View role="navigation" style={styles.bottomNav}>
              {bottomNav.map((item) => {
                const isCreate = item.key === 'create';
                return (
                  <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={isCreate ? t('nav.createListing') : item.label} accessibilityState={{ selected: tab === item.key }} onPress={() => setTab(item.key)} style={styles.navButton}>
                    <View style={[styles.navIconWrap, isCreate && styles.navIconCreate, tab === item.key && !isCreate && styles.navIconActive]}><Icon name={isCreate ? 'plus' : item.key === 'explore' ? 'search' : item.key} size={isCreate ? 25 : 21} color={isCreate ? BRAND.white : tab === item.key ? BRAND.purple : BRAND.muted} /></View>
                    {!isCreate ? <Text style={[styles.navLabel, tab === item.key && styles.navLabelActive]}>{item.label}</Text> : null}
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
        {/* Keep the launcher above mobile bottom navigation, away from forms and private messages. */}
        <FloatingStuoraBot
          desktop={isDesktop}
          compact={compactBot}
          visible={!botOpen && !botTucked && (tab === 'home' || tab === 'explore')}
          onPress={() => setBotOpen(true)}
        />
      </View>
      <StuoraBotOverlay open={botOpen} preferredCity={preferredCity} onClose={() => setBotOpen(false)} onNavigate={goToCategory} />
      <Modal aria-label={t('shell.cityTitle')} visible={cityPickerOpen} transparent animationType="fade" onRequestClose={() => setCityPickerOpen(false)}>
        <KeyboardAvoidingView style={styles.cityModalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.cityModalCard}>
            <Text style={styles.cityModalTitle}>{t('shell.cityTitle')}</Text>
            <Text style={styles.cityModalExplanation}>{t('shell.cityExplain')}</Text>
            <TextInput accessibilityLabel={t('shell.cityName')} autoCapitalize="words" autoCorrect={false} maxLength={120}
              value={cityDraft} onChangeText={setCityDraft} onSubmitEditing={saveCity}
              placeholder={t('shell.cityPlaceholder')} placeholderTextColor={BRAND.subtle} style={styles.cityInput} />
            {cityError ? <Text accessibilityRole="alert" style={styles.cityError}>{'raw' in cityError ? cityError.raw : t(cityError.key)}</Text> : null}
            {cityCandidates?.length ? (
              <View style={styles.cityCandidates}>
                {cityCandidates.map(c => (
                  <Pressable key={`${c.geonameId ?? ''}|${c.name}|${c.region}|${c.countryCode}`} accessibilityRole="button" accessibilityLabel={t('shell.cityUse', { name: c.name, where: c.region || c.country })}
                    onPress={() => setSelectedCity(c.name)} style={styles.cityCandidate}>
                    <Text style={styles.cityCandidateName}>{c.name}</Text>
                    <Text style={styles.cityCandidateMeta}>{[c.region, c.country].filter(Boolean).join(', ')}</Text>
                  </Pressable>
                ))}
                <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(citySource.url)}>
                  <Text style={styles.cityAttribution}>{citySource.label}</Text>
                </Pressable>
              </View>
            ) : null}
            {/* Named as shown (WCAG 2.5.3). */}
            <Pressable accessibilityRole="button" accessibilityLabel={t('shell.cityAll')}
              onPress={() => setSelectedCity('__all__')} style={({ pressed }) => [styles.cityAllOption, pressed && styles.pressed]}>
              <Text style={styles.cityAllOptionText}>{t('shell.cityAll')}</Text>
            </Pressable>
            {features.cityLookup && access !== 'member' ? (
              // The server only answers city checks for confirmed members (JWT + student access),
              // so the action is not offered to guests or unconfirmed accounts.
              <Text style={styles.cityHint}>
                {t(access === 'signed-out' ? 'shell.citySignInHint' : 'shell.cityConfirmHint')}
              </Text>
            ) : null}
            <View style={styles.cityActions}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('shell.cityCancel')}
                onPress={() => setCityPickerOpen(false)} style={styles.cityActionSecondary}>
                <Text style={styles.cityActionSecondaryText}>{t('shell.cancel')}</Text>
              </Pressable>
              {features.cityLookup && access === 'member' ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t('shell.cityCheck')} disabled={cityChecking}
                  onPress={() => void checkCity()} style={styles.cityActionSecondary}>
                  <Text style={styles.cityActionSecondaryText}>{t(cityChecking ? 'shell.checking' : 'shell.checkCity')}</Text>
                </Pressable>
              ) : null}
              <Pressable accessibilityRole="button" accessibilityLabel={t('shell.citySave')}
                onPress={saveCity} style={styles.cityActionPrimary}><Text style={styles.cityActionPrimaryText}>{t('shell.citySave')}</Text></Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  demoBackdrop: { flex: 1, backgroundColor: 'rgba(17,22,47,0.55)', padding: 24, alignItems: 'center', justifyContent: 'center' },
  demoPanel: { width: '100%', maxWidth: 480, padding: 24, borderRadius: 24, backgroundColor: BRAND.white, gap: 18 },
  safeArea: { flex: 1, backgroundColor: BRAND.white },
  appShell: { flex: 1, minHeight: 0, backgroundColor: BRAND.soft },
  desktopShell: { flex: 1, minHeight: 0 },
  desktopMain: { flex: 1, minHeight: 0, backgroundColor: BRAND.soft },
  desktopNavigationTablet: { paddingHorizontal: 16, gap: 10 },
  desktopNavItemTablet: { paddingHorizontal: 10 },
  desktopNavigation: { backgroundColor: BRAND.white, borderBottomWidth: 1, borderBottomColor: BRAND.line, paddingHorizontal: 28, minHeight: 74, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 22 },
  desktopNavLinks: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1, justifyContent: 'center' },
  desktopNavItem: { minHeight: 44, paddingHorizontal: 15, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  desktopNavItemActive: { backgroundColor: BRAND.purpleSoft },
  desktopNavText: { color: BRAND.muted, fontSize: 13, fontWeight: '700' },
  desktopNavTextActive: { color: BRAND.purpleText, fontWeight: '900' },
  desktopCreate: { backgroundColor: BRAND.purple, minHeight: 44, minWidth: 44, justifyContent: 'center', paddingVertical: 11, paddingHorizontal: 14, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 7 },
  desktopCreateActive: { backgroundColor: '#5931E8' },
  desktopCreateText: { color: BRAND.white, fontWeight: '900', fontSize: 13 },
  sidebar: { width: 230, backgroundColor: BRAND.white, borderRightWidth: 1, borderRightColor: BRAND.line, paddingHorizontal: 18, paddingTop: 22, paddingBottom: 18 },
  sidebarTagline: { color: BRAND.subtle, fontSize: 11, marginTop: 2, marginBottom: 22 },
  sidebarMenu: { gap: 5, flex: 1 },
  sidebarItem: { flexDirection: 'row', alignItems: 'center', minHeight: 44, borderRadius: 12, paddingHorizontal: 12, gap: 12 },
  sidebarItemActive: { backgroundColor: BRAND.purpleSoft },
  sidebarIcon: { width: 22, textAlign: 'center', fontSize: 16 },
  sidebarLabel: { color: BRAND.muted, fontWeight: '700', fontSize: 13 },
  sidebarLabelActive: { color: BRAND.purple, fontWeight: '900' },
  sidebarCreate: { flexDirection: 'row', gap: 6, backgroundColor: BRAND.purple, borderRadius: 14, minHeight: 46, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  sidebarCreateText: { color: BRAND.white, fontWeight: '900' },
  sidebarFooter: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: BRAND.line },
  sidebarUser: { color: BRAND.ink, fontWeight: '800', fontSize: 12 },
  sidebarUserSub: { color: BRAND.subtle, fontSize: 10, marginTop: 2 },
  desktopTopBar: { minHeight: 72, backgroundColor: BRAND.white, borderBottomWidth: 1, borderBottomColor: BRAND.line, paddingHorizontal: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  desktopTopTitle: { color: BRAND.ink, fontSize: 17, fontWeight: '900' },
  desktopTopSub: { color: BRAND.subtle, fontSize: 11, marginTop: 2 },
  desktopTopActions: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  savingsNav: { borderRadius: 12, backgroundColor: BRAND.purpleSoft, flexDirection: 'row', gap: 5, minHeight: 44, paddingVertical: 11, paddingHorizontal: 12, alignItems: 'center' },
  savingsNavIcon: { fontWeight: '900', color: BRAND.purpleText, fontSize: 15 },
  savingsNavText: { fontWeight: '800', color: BRAND.purpleText, fontSize: 13 },
  mobileSavings: { borderRadius: 12, backgroundColor: BRAND.purpleSoft, paddingHorizontal: 11, minHeight: 44, justifyContent: 'center' },
  mobileSavingsText: { color: BRAND.purpleText, fontSize: 13, fontWeight: '800' },
  mobileTopBar: { minHeight: 64, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: BRAND.white, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: BRAND.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  mobileTopActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  contentFrame: { flex: 1, minHeight: 0 },
  pageScroll: { flex: 1, minHeight: 0 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  logoMark: { width: 38, height: 38, borderRadius: 12, backgroundColor: BRAND.purple, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logoMarkCompact: { width: 30, height: 30, borderRadius: 9 },
  logoFoldTop: { position: 'absolute', top: -4, right: -3, width: 28, height: 15, borderRadius: 10, backgroundColor: BRAND.cyan, transform: [{ rotate: '-14deg' }] },
  logoFoldBottom: { position: 'absolute', bottom: -4, left: -2, width: 28, height: 15, borderRadius: 10, backgroundColor: '#B545F3', transform: [{ rotate: '-14deg' }] },
  logoLetter: { color: BRAND.white, fontSize: 24, fontWeight: '900', fontStyle: 'italic', zIndex: 3 },
  logoLetterCompact: { fontSize: 18 },
  brandName: { color: BRAND.ink, fontSize: 26, fontWeight: '900', letterSpacing: -1.2 },
  // The all-caps GISMATE wordmark is wider than the old one; phones up to 430 px use a smaller size.
  brandNameSmall: { fontSize: 20, letterSpacing: -0.8 },
  locationChip: { backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', borderRadius: 999, maxWidth: 150 },
  locationChipMobile: { backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, paddingHorizontal: 12, borderRadius: 999, maxWidth: 110, minWidth: 44, minHeight: 44, justifyContent: 'center' },
  cityModalBackdrop: { flex: 1, backgroundColor: 'rgba(17,22,47,0.35)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  cityModalCard: { backgroundColor: BRAND.white, borderRadius: 20, padding: 22, width: '100%', maxWidth: 450, gap: 13 },
  cityModalTitle: { fontSize: 21, fontWeight: '900', color: BRAND.ink },
  cityModalExplanation: { fontSize: 13, lineHeight: 20, color: BRAND.muted },
  cityInput: { minHeight: 48, borderRadius: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: BRAND.line, fontSize: 15, color: BRAND.ink },
  cityError: { fontSize: 12, color: '#B21F44' },
  cityCandidates: { gap: 6 },
  cityCandidate: { minHeight: 44, borderRadius: 11, borderWidth: 1, borderColor: BRAND.line, paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center' },
  cityCandidateName: { fontSize: 14, fontWeight: '800', color: BRAND.ink },
  cityCandidateMeta: { fontSize: 12, color: BRAND.muted },
  cityHint: { fontSize: 13, lineHeight: 18, color: BRAND.muted, paddingVertical: 4 },
  cityAttribution: { fontSize: 11, color: BRAND.muted, textDecorationLine: 'underline', paddingVertical: 6 },
  cityAllOption: { minHeight: 44, justifyContent: 'center' },
  cityAllOptionText: { fontSize: 14, fontWeight: '800', color: BRAND.purpleText, textDecorationLine: 'underline' },
  // Wraps on narrow phones and in German, so no button is pushed outside the dialog.
  cityActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  cityActionSecondary: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: BRAND.line, backgroundColor: BRAND.white },
  cityActionSecondaryText: { fontSize: 14, fontWeight: '800', color: BRAND.ink },
  cityActionPrimary: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 12, backgroundColor: BRAND.purple },
  cityActionPrimaryText: { fontSize: 14, fontWeight: '800', color: BRAND.white },
  locationChipText: { color: BRAND.ink, fontSize: 13, fontWeight: '800' },
  notificationButton: { width: 36, height: 36, borderRadius: 12, backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, alignItems: 'center', justifyContent: 'center' },
  miniAvatar: { width: 44, height: 44, borderRadius: 14, backgroundColor: BRAND.purple, alignItems: 'center', justifyContent: 'center' },
  miniAvatarText: { color: BRAND.white, fontWeight: '900' },
  page: { width: '100%', padding: 16, paddingBottom: 112, gap: 16 },
  pageDesktop: { maxWidth: 1440, alignSelf: 'center', paddingHorizontal: 36, paddingVertical: 28, paddingBottom: 192 },
  mobileWelcomeRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14 },
  greeting: { color: BRAND.muted, fontSize: 12, fontWeight: '700' },
  mobileHeading: { color: BRAND.ink, fontSize: 23, lineHeight: 28, fontWeight: '900', letterSpacing: -0.7, maxWidth: 260, marginTop: 3 },
  hero: { backgroundColor: BRAND.ink, borderRadius: 24, padding: 22, overflow: 'hidden', minHeight: 190, justifyContent: 'space-between' },
  heroDesktop: { minHeight: 292, padding: 34, flexDirection: 'row', alignItems: 'center' },
  heroMobile: { minHeight: 0, padding: 18, justifyContent: 'flex-end' },
  heroNarrow: { padding: 16 },
  heroSignIn: { marginTop: 16, alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 18, borderRadius: 14, backgroundColor: BRAND.white, justifyContent: 'center' },
  heroSignInText: { color: BRAND.ink, fontSize: 15, fontWeight: '900' },
  heroCopy: { flex: 1, maxWidth: 670, zIndex: 2 },
  heroOrbOne: { position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: '#2B376D', right: -70, top: -120, opacity: 0.72 },
  heroOrbTwo: { position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: '#4C2B8A', right: 120, bottom: -135, opacity: 0.55 },
  eyebrow: { color: '#B9AAFF', fontSize: 12, fontWeight: '900', letterSpacing: 1.3, marginBottom: 8 },
  heroTitle: { color: BRAND.white, fontSize: 31, lineHeight: 36, fontWeight: '900', letterSpacing: -1.2 },
  heroTitleDesktop: { fontSize: 34, lineHeight: 40 },
  heroTitleMobile: { fontSize: 24, lineHeight: 29, letterSpacing: -0.6 },
  heroTitleNarrow: { fontSize: 21, lineHeight: 26 },
  heroText: { color: '#D3D7E7', marginTop: 11, fontSize: 14, lineHeight: 21, maxWidth: 540 },
  heroSearchWrap: { marginTop: 14, width: '100%', maxWidth: 570, gap: 8 },
  heroCityCard: { alignSelf: 'flex-start', backgroundColor: '#202A55', borderWidth: 1, borderColor: '#34406F', borderRadius: 20, padding: 16, minWidth: 142, alignItems: 'center', zIndex: 2, marginTop: 18 },
  heroCityIcon: { fontSize: 34 },
  heroCityTitle: { color: BRAND.white, fontSize: 16, fontWeight: '900', marginTop: 7 },
  heroCitySub: { color: '#B9C0DA', fontSize: 10, marginTop: 2 },
  searchBox: { backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, borderRadius: 14, paddingHorizontal: 11, minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchSubmit: { backgroundColor: BRAND.purple, borderRadius: 10, paddingHorizontal: 13, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  searchSubmitText: { color: BRAND.white, fontWeight: '800', fontSize: 13 },
  searchClear: { paddingHorizontal: 10, minHeight: 44, justifyContent: 'center', borderRadius: 10, backgroundColor: BRAND.purpleSoft },
  searchClearText: { color: BRAND.purpleText, fontSize: 13, fontWeight: '800' },
  exploreSearchPanel: { gap: 8 },
  exploreSearchLabel: { color: BRAND.inkSoft, fontSize: 13, fontWeight: '800' },
  searchIcon: { fontSize: 21, color: BRAND.muted },
  // minWidth 0: a web input otherwise keeps its intrinsic width and pushes the Search button out of view.
  searchInput: { flex: 1, minWidth: 0, alignSelf: 'stretch', minHeight: 48, color: BRAND.ink, fontSize: 15 },
  sectionHeader: { gap: 2 },
  sectionHeaderInline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  mobileLanguageRow: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: -8 },
  seeAllHitArea: { minWidth: 48, minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  sectionTitle: { color: BRAND.ink, fontSize: 19, fontWeight: '900', letterSpacing: -0.35 },
  slowPreview: { color: BRAND.subtle, fontSize: 14, lineHeight: 21, padding: 16, borderRadius: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1' },
  sectionHint: { color: BRAND.subtle, fontSize: 13, marginTop: 2 },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  discoverySections: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  discoverySectionPanel: { width: '100%', backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, borderRadius: 20, padding: 12, gap: 12 },
  discoverySectionPanelDesktop: { width: '31.5%', flexGrow: 1, minWidth: 290 },
  discoverySectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  discoverySectionIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: BRAND.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  discoverySectionHeading: { flex: 1 },
  discoverySectionTitle: { color: BRAND.ink, fontSize: 17, fontWeight: '900' },
  discoverySectionSummary: { color: BRAND.muted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  discoverySectionCategories: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  discoverySectionSwitcher: { flexDirection: 'row', gap: 7 },
  discoverySectionSwitch: { flex: 1, flexDirection: 'row', gap: 6, borderRadius: 12, borderWidth: 1, borderColor: BRAND.line, backgroundColor: BRAND.white, paddingVertical: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  discoverySectionSwitchActive: { backgroundColor: BRAND.purpleSoft, borderColor: '#DDD4FF' },
  discoverySectionSwitchLabel: { color: BRAND.muted, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  discoverySectionSwitchLabelActive: { color: BRAND.purpleText },
  categoryTileGrouped: { flexBasis: '30%', flexGrow: 1 },
  // Four categories (Student Life) sit in a 2 x 2 grid instead of three plus one full-width tile.
  categoryTileGroupedPair: { flexBasis: '45%' },
  categoryTile: { flexGrow: 0, flexBasis: '22%', backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, borderRadius: 17, paddingBottom: 12, alignItems: 'center', gap: 8, overflow: 'hidden', shadowColor: '#10162F', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.04, shadowRadius: 8, elevation: 1 },
  categoryTileNarrow: { flexBasis: '30%', flexGrow: 1 },
  categoryTileDesktop: { flexBasis: '13%', minHeight: 121, justifyContent: 'flex-start' },
  categoryArtWrap: { width: '100%', overflow: 'hidden', backgroundColor: '#F1EDFF', position: 'relative', height: 74 },
  categoryPhoto: { width: '100%', height: 74, backgroundColor: '#F4F1FF' },
  categorySpotlightPhoto: { width: 225, height: 125, borderRadius: 16, backgroundColor: '#F4F1FF' },
  categorySpotlightPhotoMobile: { width: 115, height: 105, borderRadius: 13 },
  heroCommunityPhoto: { position: 'absolute', right: 20, top: 28, width: 248, height: 230, borderRadius: 18, borderWidth: 2, borderColor: '#FFFFFF', opacity: 0.96 },
  categoryIcon: { width: 43, height: 43, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  categoryEmoji: { fontSize: 21 },
  categoryName: { color: BRAND.ink, fontWeight: '800', fontSize: 13 },
  cardsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  desktopCardWrap: { width: '31.9%' },
  mobileCardWrap: { width: '48.1%' },
  listingCard: { backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, borderRadius: 18, overflow: 'hidden', minHeight: 286, width: '100%', shadowColor: '#10162F', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.04, shadowRadius: 10, elevation: 2 },
  listingCardCompact: { minHeight: 262 },
  listingVisual: { height: 145, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  listingVisualCompact: { height: 118 },
  visualBadge: { position: 'absolute', top: 10, left: 10, backgroundColor: 'rgba(255,255,255,0.9)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5, zIndex: 3 },
  visualBadgeText: { color: BRAND.ink, fontSize: 9, fontWeight: '900' },
  listingEmoji: { fontSize: 54, zIndex: 2 },
  listingEmojiCompact: { fontSize: 44 },
  visualShine: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(255,255,255,0.28)', top: -42, right: -24 },
  favoriteButton: { position: 'absolute', top: 9, right: 9, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.92)', alignItems: 'center', justifyContent: 'center', zIndex: 3 },
  favoriteText: { color: BRAND.ink, fontSize: 18 },
  listingBody: { flex: 1, padding: 12, gap: 4 },
  listingTitle: { color: BRAND.ink, fontSize: 14, fontWeight: '900', lineHeight: 18 },
  listingPrice: { color: BRAND.ink, fontSize: 14, fontWeight: '900' },
  listingSubtitle: { color: BRAND.muted, fontSize: 11 },
  listingDetail: { color: BRAND.subtle, fontSize: 10 },
  trustRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  trustDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: BRAND.green },
  badge: { color: BRAND.green, fontSize: 9, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  // The Pressable around a Pill is the touch target: at least 44 × 44.
  pillHit: { minHeight: 44, minWidth: 44, justifyContent: 'center', marginRight: 6, marginBottom: 4 },
  pill: { alignSelf: 'flex-start', backgroundColor: '#F1F2F6', paddingHorizontal: 14, minHeight: 38, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: '#F1F2F6' },
  pillActive: { backgroundColor: BRAND.purpleSoft, borderColor: '#DDD4FF' },
  pillText: { color: BRAND.muted, fontSize: 13, fontWeight: '800' },
  pillTextActive: { color: BRAND.purpleText },
  linkText: { color: BRAND.purpleText, fontWeight: '900', fontSize: 14 },
  chipsRow: { paddingVertical: 2 },
  pageHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  categorySpotlightMobile: { padding: 14, borderRadius: 18 },
  categorySpotlight: { backgroundColor: BRAND.white, borderRadius: 22, borderWidth: 1, borderColor: BRAND.line, padding: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7, overflow: 'hidden' },
  categorySpotlightText: { flex: 1, gap: 5 },
  spotlightEyebrow: { color: BRAND.purpleText, fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  spotlightCreate: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, borderRadius: 12, backgroundColor: BRAND.purple, paddingVertical: 10, paddingHorizontal: 13 },
  spotlightCreateText: { color: BRAND.white, fontWeight: '800', fontSize: 12 },
  spotlightPostingNote: { marginTop: 6, color: BRAND.purpleText, fontWeight: '800', fontSize: 13 },
  pageTitle: { color: BRAND.ink, fontSize: 29, fontWeight: '900', letterSpacing: -0.8 },
  pageTitleMobile: { fontSize: 24 },
  pageSubtitle: { color: BRAND.muted, fontSize: 13, lineHeight: 19, marginTop: 2 },
  createTopButton: { backgroundColor: BRAND.purple, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  createTopButtonText: { color: BRAND.white, fontWeight: '900', fontSize: 12 },
  resultHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  resultCount: { color: BRAND.muted, fontSize: 11 },
  successBanner: { backgroundColor: BRAND.greenSoft, borderWidth: 1, borderColor: '#C3EBD8', borderRadius: 13, padding: 12 },
  successBannerText: { color: '#0E734B', fontWeight: '800', fontSize: 12 },
  emptyState: { alignItems: 'center', paddingVertical: 42, paddingHorizontal: 20 },
  emptyEmoji: { fontSize: 38 },
  emptyTitle: { color: BRAND.ink, fontSize: 18, fontWeight: '900', marginTop: 10 },
  emptyText: { color: BRAND.muted, textAlign: 'center', marginTop: 6, lineHeight: 20, maxWidth: 380 },
  secondaryButton: { marginTop: 14, backgroundColor: BRAND.purpleSoft, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12 },
  secondaryButtonText: { color: BRAND.purple, fontWeight: '900' },
  formPage: { maxWidth: 760, alignSelf: 'center', width: '100%' },
  formCard: { backgroundColor: BRAND.white, borderRadius: 22, borderWidth: 1, borderColor: BRAND.line, padding: 18, gap: 12 },
  formHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  formIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: BRAND.purpleSoft, alignItems: 'center', justifyContent: 'center' },
  formIconText: { color: BRAND.purple, fontSize: 24, fontWeight: '900' },
  formHeaderCopy: { flex: 1 },
  formLabel: { color: BRAND.ink, fontWeight: '800', marginTop: 4, fontSize: 14 },
  field: { backgroundColor: BRAND.soft, color: BRAND.ink, borderWidth: 1, borderColor: BRAND.line, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 13, fontSize: 14, outlineStyle: Platform.OS === 'web' ? 'none' : undefined } as any,
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap' },
  primaryButton: { marginTop: 5, backgroundColor: BRAND.purple, minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  primaryButtonDisabled: { opacity: 0.4 },
  primaryButtonText: { color: BRAND.white, fontSize: 14, fontWeight: '900' },
  noteCard: { marginTop: 8, padding: 15, backgroundColor: '#FFF9E8', borderRadius: 15, borderWidth: 1, borderColor: '#F4E7AF' },
  noteTitle: { color: BRAND.ink, fontWeight: '900', marginBottom: 4 },
  noteText: { color: BRAND.muted, lineHeight: 19, fontSize: 13 },
  messagesPage: { flex: 1, flexDirection: 'row', backgroundColor: BRAND.white, margin: 28, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: BRAND.line },
  messagesPageMobile: { flexDirection: 'column', margin: 0, borderRadius: 0, borderWidth: 0, backgroundColor: BRAND.soft },
  threadPane: { width: 330, borderRightWidth: 1, borderRightColor: BRAND.line, padding: 16, backgroundColor: BRAND.white },
  threadPaneMobile: { width: '100%', borderRightWidth: 0, paddingBottom: 6 },
  messagesHeading: { marginBottom: 10 },
  threadList: { gap: 5, paddingTop: 10 },
  thread: { padding: 11, flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 13 },
  threadActive: { backgroundColor: BRAND.purpleSoft },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#F1EEFF', alignItems: 'center', justifyContent: 'center' },
  avatarEmoji: { fontSize: 21 },
  threadBody: { flex: 1, gap: 2 },
  threadName: { color: BRAND.ink, fontWeight: '900', fontSize: 12 },
  threadTime: { color: BRAND.subtle, fontSize: 9 },
  threadMessage: { color: BRAND.muted, fontSize: 11 },
  conversationPane: { flex: 1, backgroundColor: '#FCFCFE' },
  conversationPaneMobile: { margin: 14, marginTop: 8, minHeight: 330, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: BRAND.line },
  conversationHeader: { minHeight: 68, backgroundColor: BRAND.white, borderBottomWidth: 1, borderBottomColor: BRAND.line, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  conversationName: { color: BRAND.ink, fontWeight: '900', fontSize: 13 },
  onlineText: { color: BRAND.green, fontSize: 9, marginTop: 2 },
  conversationBody: { flex: 1, padding: 18, gap: 10, justifyContent: 'center' },
  bubbleIncoming: { alignSelf: 'flex-start', backgroundColor: '#EFF0F4', paddingHorizontal: 12, paddingVertical: 10, borderRadius: 15, maxWidth: '78%' },
  bubbleOutgoing: { alignSelf: 'flex-end', backgroundColor: BRAND.purple, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 15, maxWidth: '78%' },
  bubbleText: { color: BRAND.ink, lineHeight: 18, fontSize: 12 },
  bubbleTextOutgoing: { color: BRAND.white, lineHeight: 18, fontSize: 12 },
  composer: { minHeight: 58, margin: 14, backgroundColor: BRAND.white, borderWidth: 1, borderColor: BRAND.line, borderRadius: 14, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 13, justifyContent: 'space-between' },
  composerPlaceholder: { color: BRAND.subtle, fontSize: 12 },
  sendButton: { width: 34, height: 34, borderRadius: 17, backgroundColor: BRAND.purple, alignItems: 'center', justifyContent: 'center' },
  sendButtonText: { color: BRAND.white, fontSize: 12 },
  profilePage: { maxWidth: 820, alignSelf: 'center', width: '100%' },
  profileHero: { backgroundColor: BRAND.white, borderRadius: 20, borderWidth: 1, borderColor: BRAND.line, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 },
  profileAvatar: { width: 70, height: 70, borderRadius: 24, backgroundColor: BRAND.purple, alignItems: 'center', justifyContent: 'center' },
  profileAvatarText: { color: BRAND.white, fontSize: 30, fontWeight: '900' },
  profileCopy: { flex: 1 },
  profileName: { color: BRAND.ink, fontSize: 22, fontWeight: '900', letterSpacing: -0.5 },
  profileSub: { color: BRAND.muted, fontSize: 11, marginTop: 4 },
  profileBadges: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  editButton: { borderWidth: 1, borderColor: BRAND.line, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 8 },
  editButtonText: { color: BRAND.ink, fontSize: 11, fontWeight: '800' },
  profileBio: { color: BRAND.muted, fontSize: 13, lineHeight: 19 },
  statsRow: { flexDirection: 'row', gap: 10 },
  statCard: { flex: 1, backgroundColor: BRAND.white, borderRadius: 16, borderWidth: 1, borderColor: BRAND.line, padding: 15, alignItems: 'center' },
  statNumber: { color: BRAND.ink, fontSize: 22, fontWeight: '900' },
  statLabel: { color: BRAND.muted, fontSize: 10, marginTop: 2 },
  menuCard: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: BRAND.line, backgroundColor: BRAND.white },
  menuRow: { paddingHorizontal: 15, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: BRAND.line, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  menuRowLast: { borderBottomWidth: 0 },
  menuText: { color: BRAND.ink, fontWeight: '700', fontSize: 12 },
  chevron: { color: BRAND.subtle, fontSize: 20 },
  bottomNav: { backgroundColor: BRAND.white, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: BRAND.line, paddingHorizontal: 8, paddingTop: 6, paddingBottom: 6, flexDirection: 'row' },
  navButton: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 52, gap: 2 },
  navIconWrap: { width: 29, height: 29, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  navIconActive: { backgroundColor: BRAND.purpleSoft },
  navIconCreate: { width: 43, height: 43, borderRadius: 22, backgroundColor: BRAND.purple, marginTop: -16, shadowColor: '#6D4AFF', shadowOffset: { width: 0, height: 5 }, shadowOpacity: 0.24, shadowRadius: 8, elevation: 5 },
  navIcon: { color: BRAND.muted, fontWeight: '900', fontSize: 17 },
  navIconCreateText: { color: BRAND.white, fontSize: 24 },
  navLabel: { color: BRAND.muted, fontSize: 12, fontWeight: '800' },
  navLabelActive: { color: BRAND.purpleText },
  pressed: { opacity: 0.72 },
});