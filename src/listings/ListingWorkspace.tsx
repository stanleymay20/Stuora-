import React, { useEffect, useState, useRef } from 'react';
import { ActivityIndicator, BackHandler, Image, Platform, Pressable, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useAuth } from '../account/AuthProvider';
import { supabase } from '../backend/supabase';
import { Icon } from '../ui/Brand';
import { EditorialImage } from '../ui/EditorialImage';
import type { Database } from '../backend/database.types';
import ReportButton from '../moderation/ReportButton';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useListingPhotoUrl } from './listingPhotoUrls';
import { pickPrepareAndUpload } from './listingPhotoUpload';
import { features } from '../backend/features';
import { AudienceChoice, StudentOnlyBadge, type Audience } from '../account/AudienceChoice';
import { useStudentVerification } from '../account/verification';
import { localeTag, translateKnown, useLanguage } from '../i18n/LanguageProvider';
import { isPartialPrice, parsePriceCents, priceInputText } from './price';
import type { MessageKey } from '../i18n/messages';
import { notifyChanged, useOnChanged, useRefreshOnReturn } from '../backend/dataEvents';

type Row = Database['public']['Tables']['listings']['Row'];
type Housing = Database['public']['Tables']['housing_details']['Row'];
type Market = Database['public']['Tables']['marketplace_details']['Row'];
type Media = { id: string; listing_id: string; object_path: string; sort_order: number; created_at: string };
type Item = Row & { housing_details: Housing | null; marketplace_details: Market | null; listing_media: Media[] };
type Kind = 'housing' | 'marketplace';
type Condition = Database['public']['Enums']['marketplace_condition'];
type Draft = { title: string; description: string; city: string; price: string; housingType: string; furnished: boolean; bills: boolean; condition: Condition };

const PAGE_SIZE = 24;
const blank = (): Draft => ({ title: '', description: '', city: '', price: '', housingType: 'room', furnished: false, bills: false, condition: 'good' });
// Prices are shown in the APP language (de-DE "590 €", en-GB "€590"), not the device's;
// whole euros drop the cents. Typed prices: see ./price.ts (comma or dot, exact cents).
export function formatPrice(cents: number | null, locale?: string, freeLabel = 'Free'): string {
  const value = (cents ?? 0) / 100;
  if (value === 0) return freeLabel;
  const whole = Number.isInteger(value);
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `€${whole ? value.toFixed(0) : value.toFixed(2)}`;
  }
}
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;
const HOUSING_TYPES = ['room', 'wg', 'shared_room', 'studio', 'apartment', 'sublet', 'temporary'];
const CONDITIONS = ['new', 'like_new', 'good', 'fair'];
// Known values come from the catalogue; an unknown server value is shown readably as is.
export const housingTypeLabel = (value: string, t: T) => HOUSING_TYPES.includes(value) ? t(`listing.housing.${value}` as MessageKey) : value.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
export const conditionLabel = (value: string, t: T) => CONDITIONS.includes(value) ? t(`listing.condition.${value}` as MessageKey) : value.replace(/_/g, ' ');
// Students only need to see a status when a listing is no longer available.
const statusLabel = (status: string, t: T) => status === 'active' ? '' : status === 'closed' ? t('listing.unavailable') : status.replace(/_/g, ' ');

function normalizeItem(raw: unknown): Item {
  const item = raw as Item;
  return { ...item, listing_media: [...(item.listing_media ?? [])].sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)) };
}
// Photos load through short-lived signed URLs (student-only catalogue).
function ListingImage({ path, label, loadingLabel, style }: { path: string; label: string; loadingLabel: string; style: object }) {
  const uri = useListingPhotoUrl(path);
  return uri ? <Image source={{ uri }} accessibilityLabel={label} style={style} resizeMode="cover" />
    : <View accessibilityLabel={loadingLabel} style={[style, s.photoLoading]} />;
}
type Variant = 'primary' | 'secondary' | 'quiet';
function Button({ title, onPress, disabled = false, variant = 'primary' }: { title: string; onPress: () => void; disabled?: boolean; variant?: Variant }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, variant === 'secondary' && s.buttonSecondary, variant === 'quiet' && s.buttonQuiet, disabled && s.disabled, pressed && s.pressed]}><Text style={[s.buttonText, variant === 'secondary' && s.buttonTextSecondary, variant === 'quiet' && s.buttonTextQuiet]}>{title}</Text></Pressable>;
}
function Field({ label, value, onChange, multiline = false, inputMode }: { label: string; value: string; onChange: (v: string) => void; multiline?: boolean; inputMode?: 'decimal' }) {
  return <View><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} multiline={multiline} inputMode={inputMode} style={[s.input, multiline && s.description]} /></View>;
}
function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return <View style={s.row}><Text>{label}</Text><Switch accessibilityLabel={label} value={value} onValueChange={onChange} /></View>;
}
function Photo({ media, title, index, removable, disabled, onRemove }: { media: Media; title: string; index: number; removable?: boolean; disabled?: boolean; onRemove?: () => void }) {
  const { t } = useLanguage();
  return <View style={s.photoWrap}>
    <ListingImage path={media.object_path} label={t('listing.photo', { title, n: index + 1 })} loadingLabel={t('listing.photoLoading', { title, n: index + 1 })} style={s.photo} />
    {removable && onRemove ? <Pressable accessibilityRole="button" accessibilityLabel={t('listing.removePhotoLabel', { n: index + 1 })} disabled={disabled} onPress={onRemove} style={[s.removePhoto, disabled && s.disabled]}><Text style={s.removePhotoText}>{t('listing.removePhoto')}</Text></Pressable> : null}
  </View>;
}

export default function ListingWorkspace({ category, mode = 'browse', search: searchInput = '', preferredCity = '', preview = false, onSettled, onAccount, onMessage, onCreate, onClearSearch }: { onSettled?: (city: string) => void; category: 'Housing' | 'Marketplace'; mode?: 'browse' | 'create'; search?: string; preferredCity?: string; preview?: boolean; onAccount: () => void; onMessage?: (conversationId: string) => void; onCreate?: () => void; onClearSearch?: () => void }) {
  const { session, profile, profileLoading, initializing, error: profileError } = useAuth();
  const { t, language } = useLanguage();
  const money = (cents: number | null) => formatPrice(cents, localeTag(language), t('listing.free'));
  const { width } = useWindowDimensions();
  const compactWideEmpty = preview && width >= 760;
  const kind: Kind = category === 'Housing' ? 'housing' : 'marketplace';
  const userId = session?.user.id;
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  // Tells Home that this preview has reached its height for a city.
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const [error, setError] = useState<MessageKey | ''>('');
  const [own, setOwn] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [savedState, setSavedState] = useState<'idle' | 'loading' | 'saved' | 'unsaved' | 'error'>('idle');
  const [savedRevision, setSavedRevision] = useState(0);
  const [cityFilter, setCityFilter] = useState(preferredCity);
  useEffect(() => { setCityFilter(preferredCity); }, [preferredCity]);
  const [maxPrice, setMaxPrice] = useState('');
  const hasListingFilters = Boolean(cityFilter.trim() || maxPrice.trim());
  // Debounce typed search and filters so each keystroke is not a database query.
  const search = useDebouncedValue(searchInput, 300);
  const debouncedCity = useDebouncedValue(cityFilter, 300);
  // A city chosen elsewhere (picker, profile) applies at once; only typing is debounced,
  // otherwise a late filter change would reset a listing the student already opened.
  const cityQuery = cityFilter === preferredCity ? cityFilter : debouncedCity;
  const priceQuery = useDebouncedValue(maxPrice, 300);
  const [revision, setRevision] = useState(0);
  useOnChanged('listings', () => setRevision(v => v + 1));
  useRefreshOnReturn(() => setRevision(v => v + 1));
  const [pages, setPages] = useState(1);
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<Item | null>(null);
  const [editing, setEditing] = useState(false);
  const narrow = width < 760;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount = (cityFilter.trim() && cityFilter.trim() !== preferredCity.trim() ? 1 : 0) + (maxPrice.trim() ? 1 : 0);
  const [draft, setDraft] = useState<Draft>(() => blank());
  const [audience, setAudience] = useState<Audience>('members');
  const { verifiedStudent } = useStudentVerification(mode === 'create' ? session : null);
  useEffect(() => {
    // Suggested city comes from real profile/selection; never silently assume Berlin.
    if (mode === 'create' && !editing && !draft.city.trim()) {
      const candidate = preferredCity || profile?.city?.trim() || '';
      if (candidate) setDraft(current => ({ ...current, city: candidate }));
    }
  }, [mode, editing, draft.city, preferredCity, profile?.city]);
  const [busy, setBusy] = useState(false);
  // Message keys, or a photo service's own text ({ text }), translated at render.
  const [notice, setNotice] = useState<MessageKey | ''>('');
  const [closeAction, setCloseAction] = useState<'archive' | 'fulfil' | null>(null);
  const fulfilLabel = t(kind === 'housing' ? 'listing.markTaken' : 'listing.markSold');
  const [actionError, setActionError] = useState<MessageKey | { text: string } | ''>('');

  useEffect(() => {
    // Never carry another account's saved-only filter across identity changes.
    setSavedOnly(false);
    setSavedState('idle');
  }, [userId]);

  useEffect(() => {
    if (!selected || !userId || selected.owner_id === userId || selected.status !== 'active') {
      setSavedState('idle');
      return;
    }
    let current = true;
    setSavedState('loading');
    void Promise.resolve(supabase.from('saved_listings').select('listing_id')
      .eq('user_id', userId).eq('listing_id', selected.id).maybeSingle())
      .then(({ data, error: issue }) => {
        if (current) setSavedState(issue ? 'error' : data ? 'saved' : 'unsaved');
      }).catch(() => { if (current) setSavedState('error'); });
    return () => { current = false; };
  }, [selected?.id, selected?.status, selected?.owner_id, userId, savedRevision]);

  async function toggleSaved() {
    if (!selected || !userId || busy || !['saved', 'unsaved'].includes(savedState)) return;
    if (selected.status !== 'active' || selected.owner_id === userId) return;
    const itemId = selected.id;
    const wasSaved = savedState === 'saved';
    setBusy(true); setActionError(''); setNotice('');
    try {
      if (wasSaved) {
        const { error: issue } = await supabase.from('saved_listings')
          .delete().eq('user_id', userId).eq('listing_id', itemId);
        if (issue) throw issue;
      } else {
        const { error: issue } = await supabase.from('saved_listings').upsert(
          { user_id: userId, listing_id: itemId },
          { onConflict: 'user_id,listing_id', ignoreDuplicates: true }
        );
        if (issue) throw issue;
      }
      setSavedState(wasSaved ? 'unsaved' : 'saved');
      setSavedRevision(v => v + 1);
      if (wasSaved && savedOnly) setSelected(null);
      setRevision(v => v + 1);
      setNotice(wasSaved ? 'listing.unsaved' : 'listing.saved');
    } catch {
      setActionError('listing.saveToggleFailed');
      setSavedRevision(v => v + 1);
    } finally { setBusy(false); }
  }

  useEffect(() => {
    setPages(1); setSelected(null); setEditing(false); setDraft(blank()); setNotice(''); setActionError(''); setCloseAction(null);
  }, [kind, mode, userId, own, search, cityQuery, priceQuery]);

  useEffect(() => {
    if (mode === 'create') { setLoading(false); return; }
    const ac = new AbortController();
    const done = () => { setLoading(false); settled.current?.(cityQuery); };
    setLoading(true); setError(''); setItems([]);
    const timeout = setTimeout(() => {
      setError('listing.loadFailed');
      done();
      ac.abort();
    }, 15000);
    // The saved view joins through the user's RLS-scoped saved_listings rows.
    // Never fetch everyone's saved records and filter them on the client.
    const embedded = savedOnly && !!userId;
    const detailSelect = '*,housing_details(*),marketplace_details(*),listing_media(id,listing_id,object_path,sort_order,created_at)';
    let query: any = embedded
      ? (supabase.from('saved_listings') as any)
        .select('listing_id,listings!inner(' + detailSelect + ')')
        .eq('user_id', userId)
        .eq('listings.kind', kind)
        .eq('listings.status', 'active')
        .order('created_at', { ascending: false })
        .range(0, pages * PAGE_SIZE)
        .abortSignal(ac.signal)
      : (supabase.from('listings') as any)
        .select(detailSelect)
        .eq('kind', kind)
        .order('created_at', { ascending: false })
        .order('id')
        .range(0, pages * PAGE_SIZE)
        .abortSignal(ac.signal);
    if (!embedded) query = own && userId ? query.eq('owner_id', userId) : query.eq('status', 'active');
    const field = (name: string) => embedded ? 'listings.' + name : name;
    if (search.trim()) query = query.ilike(field('title'), '%' + search.trim().replace(/[\\%_]/g, '\\$&') + '%');
    if (cityQuery.trim()) query = query.ilike(field('city'), '%' + cityQuery.trim().replace(/[\\%_]/g, '\\$&') + '%');
    // Only a complete amount filters ("12," while typing does not); exact cents, either separator.
    const maxCents = priceQuery.trim() ? parsePriceCents(priceQuery) : null;
    if (maxCents !== null) query = query.lte(field('price_cents'), maxCents);
    void Promise.resolve(query).then((result: any) => {
      if (ac.signal.aborted) return;
      if (result.error) setError('listing.loadFailed');
      else {
        const rows = (result.data ?? []).map((raw: any) => normalizeItem(embedded ? raw.listings : raw));
        setItems(rows.slice(0, pages * PAGE_SIZE));
        setMore(rows.length > pages * PAGE_SIZE);
      }
      done();
    }).catch(() => {
      if (!ac.signal.aborted) { setError('listing.loadFailed'); done(); }
    }).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); ac.abort(); };
  }, [kind, userId, own, savedOnly, revision, pages, search, cityQuery, priceQuery, mode]);

  const change = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(d => ({ ...d, [key]: value }));
  function replaceItem(item: Item) {
    setSelected(item);
    setItems(rows => rows.map(row => row.id === item.id ? item : row));
  }
  async function fetchItem(id: string) {
    const { data, error: issue } = await (supabase.from('listings') as any)
      .select('*,housing_details(*),marketplace_details(*),listing_media(id,listing_id,object_path,sort_order,created_at)')
      .eq('id', id)
      .single();
    if (issue || !data) throw issue ?? new Error('Listing not found');
    return normalizeItem(data);
  }
  function edit(item: Item) {
    setDraft({ title: item.title, description: item.description, city: item.city, price: priceInputText(item.price_cents ?? 0, language), housingType: item.housing_details?.housing_type ?? 'room', furnished: item.housing_details?.furnished ?? false, bills: item.housing_details?.bills_included ?? false, condition: item.marketplace_details?.item_condition ?? 'good' });
    setEditing(true); setActionError(''); setNotice('');
  }

  async function save() {
    setActionError(''); setNotice('');
    if (draft.title.trim().length < 3 || draft.title.trim().length > 140) return setActionError('listing.titleLength');
    if (draft.city.trim().length < 2 || draft.city.trim().length > 120) return setActionError('listing.cityLength');
    if (draft.description.trim().length > 4000) return setActionError('listing.descriptionLength');
    const cents = parsePriceCents(draft.price);
    if (cents === null) return setActionError('listing.priceFormat');
    setBusy(true);
    try {
      const fields = { p_kind: kind, p_title: draft.title.trim(), p_description: draft.description.trim(), p_city: draft.city.trim(), p_price_cents: cents, p_housing_type: draft.housingType, p_furnished: draft.furnished, p_bills_included: draft.bills, p_condition: draft.condition };
      // A new student-only listing is created and narrowed in one server transaction.
      const { data: savedId, error: issue } = !editing && audience === 'verified_students'
        ? await supabase.rpc('save_student_listing_for_audience', { p_audience: audience, ...fields })
        : await supabase.rpc('save_student_listing', { p_id: editing ? selected!.id : null, ...fields });
      if (issue || !savedId) throw issue ?? new Error('Missing listing id');
      setDraft(blank()); setAudience('members'); setEditing(false); notifyChanged('listings');
      try {
        const item = await fetchItem(savedId);
        replaceItem(item);
        setNotice(features.listingPhotos ? 'listing.savedWithPhotos' : 'listing.savedPhotosPaused');
      } catch {
        setSelected(null);
        setNotice('listing.savedRefresh');
      }
    } catch {
      setActionError('listing.saveFailed');
    } finally { setBusy(false); }
  }

  // Client-side raw Storage uploads were removed. Any future image creation
  // must use the verified, authenticated server-side decoder and RLS cutover.

  async function addPhoto() {
    if (!selected || !userId || busy) return;
    setActionError(''); setNotice(''); setBusy(true);
    try {
      const photo = await pickPrepareAndUpload(selected.id, userId);
      if (!photo) return;
      const updated = { ...selected, listing_media: [...selected.listing_media, photo].sort((a, b) => a.sort_order - b.sort_order) };
      replaceItem(updated);
      setNotice('listing.photoAdded');
    } catch (err) {
      // The photo pipeline's fixed messages are translated at render (translateKnown).
      setActionError(err instanceof Error ? { text: err.message } : 'listing.photoFailed');
    } finally { setBusy(false); }
  }

  async function removePhoto(media: Media) {
    if (!selected || !userId || selected.owner_id !== userId) return;
    setBusy(true); setActionError(''); setNotice('');
    try {
      const { error: metadataIssue } = await (supabase.from('listing_media') as any).delete().eq('id', media.id).eq('listing_id', selected.id);
      if (metadataIssue) throw metadataIssue;
      const { error: storageIssue } = await supabase.storage.from('listing-media').remove([media.object_path]);
      const updated = { ...selected, listing_media: selected.listing_media.filter(item => item.id !== media.id) };
      replaceItem(updated);
      if (storageIssue) setNotice('listing.photoRemovedLater');
      else setNotice('listing.photoRemoved');
    } catch {
      setActionError('listing.photoRemoveFailed');
    } finally { setBusy(false); }
  }

  async function closeListing() {
    if (!selected || !userId || !closeAction || selected.owner_id !== userId || selected.status !== 'active') return;
    setBusy(true); setActionError('');
    try {
      const { error: issue } = await supabase.from('listings').update({ status: 'closed' }).eq('id', selected.id).eq('owner_id', userId).eq('status', 'active').select('id').single();
      if (issue) throw issue;
      setSelected(null); setCloseAction(null); setNotice(closeAction === 'archive' ? 'listing.archived' : kind === 'housing' ? 'listing.closedRoom' : 'listing.closedSold'); notifyChanged('listings');
    } catch { setActionError('listing.closeFailed'); }
    finally { setBusy(false); }
  }

  async function messageOwner() {
    if (!selected) return;
    setActionError(''); setNotice('');
    if (!session || !profile || profileError) { onAccount(); return; }
    if (selected.owner_id === userId || selected.status !== 'active') return;
    setBusy(true);
    try {
      const { data: conversationId, error: issue } = await (supabase.rpc as any)('start_listing_conversation', { p_listing_id: selected.id });
      if (issue || typeof conversationId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(conversationId)) {
        throw issue ?? new Error('Conversation reference missing');
      }
      setNotice('listing.conversationReady');
      onMessage?.(conversationId);
    } catch {
      setActionError('listing.conversationFailed');
    } finally { setBusy(false); }
  }

  const form = (mode === 'create' && !selected) || editing;
  const closeDetail = () => { setSelected(null); setCloseAction(null); setActionError(''); setNotice(''); };
  // Android back closes an open listing or edit form before leaving the screen.
  useEffect(() => {
    if (Platform.OS === 'web' || (!selected && !editing)) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busy) return true;
      if (editing) { setEditing(false); setActionError(''); return true; }
      closeDetail();
      return true;
    });
    return () => subscription.remove();
  }, [selected, editing, busy]);
  return <View style={s.workspace}>
    {notice ? <Text accessibilityLiveRegion="polite" style={s.notice}>{t(notice)}</Text> : null}
    {actionError ? <Text accessibilityRole="alert" style={s.error}>{typeof actionError === 'object' ? translateKnown(language, actionError.text) : t(actionError)}</Text> : null}

    {form ? initializing || profileLoading ? <ActivityIndicator accessibilityLabel={t('listing.loadingAccount')} /> : !session || !profile || profileError ? <View style={s.card}><Text style={s.text}>{t('listing.signInToPublish')}</Text><Button title={t('listing.openAccount')} onPress={onAccount} /></View> : <View style={s.card}>
      <Text style={s.title}>{t(editing ? 'listing.edit' : kind === 'housing' ? 'listing.publishHousing' : 'listing.publishMarketplace')}</Text>
      <Text style={s.hint}>{t(features.listingPhotos ? 'listing.hintPhotos' : kind === 'housing' ? 'listing.hintNoPhotosRoom' : 'listing.hintNoPhotosItem')} {t('listing.hintPrivacy')}</Text>
      <Field label={t('listing.fieldTitle')} value={draft.title} onChange={v => change('title', v)} />
      <Field label={t('listing.fieldDescription')} value={draft.description} onChange={v => change('description', v)} multiline />
      <Field label={t('listing.fieldCity')} value={draft.city} onChange={v => change('city', v)} />
      <Field label={t(kind === 'housing' ? 'listing.fieldRent' : 'listing.fieldPrice')} value={draft.price} onChange={v => change('price', v)} inputMode="decimal" />
      <Text style={s.label}>{t(kind === 'housing' ? 'listing.housingType' : 'listing.itemCondition')}</Text>
      <View style={s.wrap}>{(kind === 'housing' ? ['room', 'wg', 'studio', 'apartment', 'sublet', 'temporary'] : ['new', 'like_new', 'good', 'fair']).map(value => <Pressable key={value} accessibilityRole="button" accessibilityLabel={kind === 'housing' ? housingTypeLabel(value, t) : conditionLabel(value, t)} accessibilityState={{ selected: value === (kind === 'housing' ? draft.housingType : draft.condition) }} onPress={() => kind === 'housing' ? change('housingType', value) : change('condition', value as Condition)} style={[s.choice, value === (kind === 'housing' ? draft.housingType : draft.condition) && s.chosen]}><Text style={[s.choiceText, value === (kind === 'housing' ? draft.housingType : draft.condition) && s.chosenText]}>{kind === 'housing' ? housingTypeLabel(value, t) : conditionLabel(value, t)}</Text></Pressable>)}</View>
      {kind === 'housing' ? <><Toggle label={t('listing.furnished')} value={draft.furnished} onChange={v => change('furnished', v)} /><Toggle label={t('listing.billsIncluded')} value={draft.bills} onChange={v => change('bills', v)} /></> : <Text style={s.hint}>{t('listing.oneItem')}</Text>}
      {!editing ? <AudienceChoice value={audience} onChange={setAudience} disabled={busy} verifiedStudent={verifiedStudent} /> : null}
      <Button title={t(busy ? 'listing.saving' : editing ? 'listing.saveChanges' : 'listing.publish')} onPress={() => void save()} disabled={busy} />
      {editing ? <Button variant="secondary" title={t('listing.cancelEdit')} onPress={() => { setEditing(false); setActionError(''); }} disabled={busy} /> : null}
    </View> : selected ? <View style={s.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={t(mode === 'create' ? 'listing.createAnother' : 'listing.backToListings')} disabled={busy} onPress={closeDetail} style={({ pressed }) => [s.backRow, pressed && s.pressed]}>
        <Icon name="back" size={20} color="#5B34E6" /><Text style={s.backText}>{t(mode === 'create' ? 'listing.createAnother' : 'listing.allListings')}</Text>
      </Pressable>
      <Text style={s.title}>{selected.title}</Text>
      <StudentOnlyBadge audience={(selected as { audience?: string }).audience} />
      <View style={s.photoGrid}>{selected.listing_media.map((media, index) => <Photo key={media.id} media={media} title={selected.title} index={index} removable={selected.owner_id === userId} disabled={busy} onRemove={() => void removePhoto(media)} />)}</View>
      <Text style={s.price}>{money(selected.price_cents)}{kind === 'housing' && selected.price_cents ? t('listing.perMonth') : ''}</Text>
      <View style={s.listingMeta}><Icon name="location" size={16} color="#555C72" /><Text style={s.metaText}>{selected.city}{statusLabel(selected.status, t) ? ` · ${statusLabel(selected.status, t)}` : ''}</Text></View>
      {selected.housing_details ? <Text style={s.facts}>{housingTypeLabel(selected.housing_details.housing_type, t)} · {t(selected.housing_details.furnished ? 'listing.furnished' : 'listing.unfurnished')} · {t(selected.housing_details.bills_included ? 'listing.billsIncluded' : 'listing.billsExtra')}</Text> : null}
      {selected.marketplace_details ? <Text style={s.facts}>{t('listing.condition', { condition: conditionLabel(selected.marketplace_details.item_condition, t) })}</Text> : null}
      <Text style={s.text}>{selected.description || t('listing.noDescription')}</Text>
      {selected.owner_id === userId && selected.status === 'active' ? (features.listingPhotos
        ? (selected.listing_media.length < 6
          ? <Pressable accessibilityRole="button" accessibilityLabel={t('listing.addPhoto')} disabled={busy} onPress={() => void addPhoto()} style={[s.removePhoto, busy && s.disabled]}><Text style={s.removePhotoText}>{t(busy ? 'listing.processingPhoto' : 'listing.addPhoto')}</Text></Pressable>
          : <Text style={s.hint}>{t('listing.maxPhotos')}</Text>)
        : <Text style={s.hint}>{t('listing.photosPaused')}</Text>) : null}
      {selected.owner_id !== userId && selected.status === 'active' ? <>
        <Button title={t(session && profile && !profileError ? 'listing.messageOwner' : 'listing.signInToMessage')} onPress={() => void messageOwner()} disabled={busy} />
        {!session || !profile || profileError
          ? <Button variant="secondary" title={t('listing.signInToSave')} onPress={onAccount} />
          : savedState === 'error'
            ? <><Text accessibilityRole="alert" style={s.error}>{t('listing.savedCheckFailed')}</Text><Button variant="secondary" title={t('listing.retrySaved')} onPress={() => setSavedRevision(v => v + 1)} /></>
            : <Button variant="secondary" title={t(savedState === 'saved' ? 'listing.removeSaved' : savedState === 'loading' ? 'listing.checkingSaved' : 'listing.save')}
                onPress={() => void toggleSaved()} disabled={busy || savedState === 'loading' || savedState === 'idle'} />}
        {session && profile && !profileError ? <ReportButton kind="listing" targetId={selected.id} /> : null}
      </> : null}
      {selected.owner_id === userId && selected.status === 'active' ? <>
        <Button variant="secondary" title={t('listing.edit')} onPress={() => edit(selected)} disabled={busy} />
        {closeAction ? <>
          <Text>{t(closeAction === 'archive' ? 'listing.archiveQ' : kind === 'housing' ? 'listing.takenQ' : 'listing.soldQ')} {t('listing.closeWarning')}</Text>
          <Button title={t(closeAction === 'archive' ? 'listing.confirmArchive' : kind === 'housing' ? 'listing.confirmTaken' : 'listing.confirmSold')} onPress={() => void closeListing()} disabled={busy} />
          <Button variant="secondary" title={t('listing.keep')} onPress={() => { setCloseAction(null); setActionError(''); }} disabled={busy} />
        </> : <>
          <Button variant="secondary" title={fulfilLabel} onPress={() => setCloseAction('fulfil')} disabled={busy} />
          <Button variant="quiet" title={t('listing.archive')} onPress={() => setCloseAction('archive')} disabled={busy} />
        </>}
      </> : null}
    </View> : <>
      {!preview ? (
        <View style={s.filters}>
          <View style={s.toolbarRow}>
          {session ? (
            <View style={[s.segment, s.segmentGrow]}>
              {([['all', 'listing.segAll', 'listing.segAllLabel'], ['own', 'listing.segMine', 'listing.segMineLabel'], ['saved', 'listing.segSaved', 'listing.segSavedLabel']] as const).map(([value, labelKey, a11yKey]) => {
                const active = value === 'own' ? own : value === 'saved' ? savedOnly : !own && !savedOnly;
                return <Pressable key={value} accessibilityRole="button" accessibilityLabel={t(a11yKey)} accessibilityState={{ selected: active }}
                  onPress={() => { setOwn(value === 'own'); setSavedOnly(value === 'saved'); }}
                  style={({ pressed }) => [s.segmentItem, active && s.segmentItemActive, pressed && s.pressed]}>
                  <Text style={[s.segmentText, active && s.segmentTextActive]}>{t(labelKey)}</Text>
                </Pressable>;
              })}
            </View>
          ) : null}
          {narrow ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t(filtersOpen ? 'listing.hideFilters' : 'listing.showFilters')} accessibilityState={{ expanded: filtersOpen }}
              onPress={() => setFiltersOpen(v => !v)} style={({ pressed }) => [s.filterToggle, pressed && s.pressed]}>
              <Icon name="filter" size={18} color="#5B34E6" />
              <Text style={s.filterToggleText}>{t('listing.filters')}{activeFilterCount ? ` (${activeFilterCount})` : ''}</Text>
            </Pressable>
          ) : null}
          </View>
          {!narrow || filtersOpen ? <>
            <View style={s.filterFields}>
              <View style={s.filterField}>
                <Text style={s.filterLabel}>{t('listing.city')}</Text>
                <TextInput accessibilityLabel={t('listing.cityFilterLabel')} value={cityFilter} onChangeText={setCityFilter} placeholder={t('listing.allCities')} placeholderTextColor="#646B80" style={s.filterInput} />
              </View>
              <View style={s.filterField}>
                <Text style={s.filterLabel}>{t(kind === 'housing' ? 'listing.maxRent' : 'listing.maxPrice')}</Text>
                <TextInput accessibilityLabel={t('listing.maxPriceLabel')} inputMode="decimal" value={maxPrice} onChangeText={value => { if (isPartialPrice(value)) setMaxPrice(value); }} placeholder={t('listing.noMax')} placeholderTextColor="#646B80" style={s.filterInput} />
              </View>
            </View>
            <View style={s.filterActions}>
              {kind === 'marketplace' && <Button variant="secondary" title={t(maxPrice === '0' ? 'listing.removeFree' : 'listing.showFree')}
                onPress={() => setMaxPrice(maxPrice === '0' ? '' : '0')} />}
              {hasListingFilters ? <Button variant="quiet" title={t('listing.clearFilters')} onPress={() => { setCityFilter(''); setMaxPrice(''); }} /> : null}
            </View>
          </> : null}
        </View>
      ) : null}
      <View style={s.resultsHeading}>
        <Text style={s.resultsTitle}>{t(savedOnly ? 'listing.headingSaved' : own ? 'listing.headingMine' : 'listing.headingAvailable')}</Text>
        <View style={s.resultsRight}>
          {!loading && !error ? <Text style={s.resultsCaption}>{t('listing.shown', { n: items.length })}{more ? t('listing.more') : ''}</Text> : null}
          {/* No manual refresh: saving, closing and republishing reconcile this list, and it reloads on return to the app. */}
        </View>
      </View>
      {loading ? <ActivityIndicator accessibilityLabel={t('listing.loading')} /> : error ? <View><Text accessibilityRole="alert" style={s.error}>{t(error as MessageKey)}</Text><Button variant="secondary" title={t('listing.retry')} onPress={() => setRevision(v => v + 1)} /></View> : <>
        {!items.length ? <View style={[s.emptyListings, preview && s.emptyPreview, compactWideEmpty && s.emptyPreviewWide]}>
          <EditorialImage kind={search.trim() ? 'EmptySearch' : category === 'Housing' ? 'EmptyHousing' : 'Marketplace'} style={[s.emptyArt, compactWideEmpty && s.emptyArtWide]} cover={false} label={t('listing.emptyImage')} />
          <View style={[s.emptyCopy, compactWideEmpty && s.emptyCopyWide]}>
            <Text style={[s.emptyTitle, compactWideEmpty && s.emptyTitleWide]}>{t(kind === 'housing' ? 'listing.emptyHousing' : 'listing.emptyMarketplace')}</Text>
            <Text style={[s.emptyCaption, compactWideEmpty && s.emptyCaptionWide]}>{t(search.trim() ? 'listing.emptySearch'
              : savedOnly ? (hasListingFilters ? 'listing.emptySavedFiltered' : 'listing.emptySaved')
              : hasListingFilters ? 'listing.emptyFiltered'
              : own ? 'listing.emptyMine'
              : 'listing.emptyAll')}</Text>
            {search.trim() && onClearSearch ? <Button variant="secondary" title={t('listing.clearSearch')} onPress={onClearSearch} /> : !search.trim() && onCreate ? <Button title={t(kind === 'housing' ? 'listing.postHousing' : 'listing.postMarketplace')} onPress={onCreate} /> : null}
          </View>
        </View> : null}
        <View style={s.grid}>{(preview ? items.slice(0, 4) : items).map(item => {
          const cover = item.listing_media[0];
          const facts = item.housing_details ? housingTypeLabel(item.housing_details.housing_type, t) : item.marketplace_details ? conditionLabel(item.marketplace_details.item_condition, t) : '';
          // No photo: a compact text card instead of a large empty placeholder.
          return <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={t('listing.view', { title: item.title })} onPress={() => { setSelected(item); setNotice(''); setActionError(''); }} style={({ pressed }) => [s.listing, !cover && s.listingTextOnly, pressed && s.pressed]}>
            {cover ? <View style={s.coverWrap}><ListingImage path={cover.object_path} label={t('listing.cover', { title: item.title })} loadingLabel={t('listing.coverLoading', { title: item.title })} style={s.cardImage} /></View> : null}
            <View style={[s.listingDetails, !cover && s.listingDetailsRow]}>
              {!cover ? <View style={s.cardIcon}><Icon name={kind === 'housing' ? 'housing' : 'marketplace'} size={24} color="#5B34E6" /></View> : null}
              <View style={s.listingCopy}>
                <Text style={s.cardTitle} numberOfLines={2}>{item.title}</Text>
                <StudentOnlyBadge audience={(item as { audience?: string }).audience} />
                <Text style={s.price}>{money(item.price_cents)}{kind === 'housing' && item.price_cents ? t('listing.perMonth') : ''}</Text>
                <View style={s.listingMeta}><Icon name="location" size={15} color="#555C72" /><Text style={s.metaText} numberOfLines={1}>{[item.city, facts, statusLabel(item.status, t)].filter(Boolean).join(' · ')}</Text></View>
              </View>
            </View>
          </Pressable>;
        })}</View>
        {more && !preview ? <Button variant="secondary" title={t('listing.loadMore')} onPress={() => setPages(v => v + 1)} /> : null}
      </>}
    </>}
  </View>;
}

const s = StyleSheet.create({
  photoLoading: { backgroundColor: '#F4F1FF' },
  workspace: { gap: 16, width: '100%' },
  filters: { gap: 10 },
  toolbarRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  segmentGrow: { flex: 1 },
  segment: { flexDirection: 'row', backgroundColor: '#F1F2F6', borderRadius: 14, padding: 3, gap: 3 },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segmentItemActive: { backgroundColor: '#FFFFFF', shadowColor: '#11162F', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 3, elevation: 1 },
  segmentText: { color: '#555C72', fontSize: 14, fontWeight: '800' },
  segmentTextActive: { color: '#11162F' },
  filterToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: '#D5D7E2', backgroundColor: '#FFFFFF' },
  filterToggleText: { color: '#5B34E6', fontSize: 14, fontWeight: '800' },
  filterActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  resultsRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  refresh: { minHeight: 44, minWidth: 44, paddingHorizontal: 6, justifyContent: 'center' },
  refreshText: { color: '#5B34E6', fontSize: 14, fontWeight: '800' },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, alignSelf: 'flex-start', paddingRight: 8 },
  backText: { color: '#5B34E6', fontSize: 15, fontWeight: '800' },
  facts: { color: '#252B4A', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.72 },
  filterFields: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  resultsHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 9 },
  resultsTitle: { color: '#11162F', fontWeight: '900', fontSize: 17 },
  resultsCaption: { color: '#555C72', fontWeight: '700', fontSize: 13 },
  filterField: { flexGrow: 1, flexBasis: 180, minWidth: 150, gap: 7 },
  filterLabel: { fontSize: 13, fontWeight: '800', color: '#252B4A' },
  filterInput: { backgroundColor: '#FFFFFF', borderColor: '#D5D7E2', borderWidth: 1, borderRadius: 11, paddingHorizontal: 12, minHeight: 48, fontSize: 15, color: '#11162F' },
  card: { backgroundColor: '#FFFFFF', padding: 20, borderRadius: 18, borderWidth: 1, borderColor: '#E9EAF1', gap: 14 },
  title: { fontSize: 18, fontWeight: '700', color: '#11162F' },
  text: { fontSize: 15, lineHeight: 23, color: '#252B4A' },
  hint: { color: '#555C72', fontSize: 13, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '600', color: '#252B4A', marginBottom: 7 },
  input: { borderWidth: 1, borderColor: '#D5D7E2', borderRadius: 12, padding: 12, fontSize: 16, color: '#11162F', backgroundColor: '#FFF' },
  description: { minHeight: 100, textAlignVertical: 'top' },
  button: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#7048FF', alignItems: 'center', justifyContent: 'center' },
  buttonSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#D5D7E2' },
  buttonQuiet: { backgroundColor: 'transparent', minHeight: 44, paddingHorizontal: 4, alignSelf: 'flex-start' },
  buttonText: { color: '#FFFFFF', fontWeight: '800', fontSize: 15 },
  buttonTextSecondary: { color: '#11162F' },
  buttonTextQuiet: { color: '#5B34E6', textDecorationLine: 'underline' },
  disabled: { opacity: 0.48 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' },
  choice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: '#D5D7E2', backgroundColor: '#FFFFFF' },
  chosen: { borderColor: '#7048FF', backgroundColor: '#F1EDFF' },
  choiceText: { color: '#252B4A', fontSize: 14, fontWeight: '600' },
  chosenText: { color: '#5B34E6', fontWeight: '800' },
  notice: { backgroundColor: '#EDFFF4', color: '#136B3A', padding: 12, borderRadius: 10 },
  error: { backgroundColor: '#FFF0F0', color: '#9C2D2D', padding: 12, borderRadius: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  listing: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 19, overflow: 'hidden', minWidth: 220, flexGrow: 1, flexBasis: 220, maxWidth: 390, shadowColor: '#11162F', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.06, shadowRadius: 14, elevation: 2 },
  listingTextOnly: { borderRadius: 16 },
  coverWrap: { backgroundColor: '#F4F1FF' },
  listingDetails: { padding: 16, gap: 8 },
  listingDetailsRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14 },
  listingCopy: { flex: 1, gap: 4 },
  cardIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#F4F1FF', alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 16, lineHeight: 21, fontWeight: '800', color: '#11162F' },
  listingMeta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 13, color: '#555C72', flexShrink: 1 },
  visual: { height: 174, backgroundColor: '#F4F1FF', alignItems: 'center', justifyContent: 'center', gap: 8 },
  cardImage: { width: '100%', height: 174, backgroundColor: '#F4F1FF' },
  price: { fontWeight: '900', color: '#11162F', fontSize: 18 },
  emptyListings: { borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', paddingVertical: 27, paddingHorizontal: 22, alignItems: 'center', gap: 12 },
  emptyPreview: { paddingVertical: 14, paddingHorizontal: 16, gap: 8 },
  emptyArt: { width: 160, height: 95, borderRadius: 12 },
  emptyArtWide: { width: 155, height: 82 },
  emptyPreviewWide: { flexDirection: 'row', justifyContent: 'center', gap: 22, minHeight: 150 },
  emptyCopy: { alignItems: 'center', gap: 8, flexShrink: 1 },
  emptyCopyWide: { alignItems: 'flex-start', maxWidth: 500 },
  emptyTitleWide: { textAlign: 'left' },
  emptyCaptionWide: { textAlign: 'left' },
  emptyIcon: { width: 64, height: 64, borderRadius: 21, backgroundColor: '#F1EDFF', justifyContent: 'center', alignItems: 'center' },
  emptyTitle: { color: '#11162F', fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyCaption: { color: '#555C72', fontSize: 13, lineHeight: 19, textAlign: 'center', maxWidth: 420 },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  photoWrap: { width: 160, gap: 6 },
  photo: { width: 160, height: 130, borderRadius: 12, backgroundColor: '#F4F1FF' },
  removePhoto: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#F2F3F7' },
  removePhotoText: { color: '#9C2D2D', fontWeight: '700', fontSize: 12 },
  detailPlaceholder: { minHeight: 160, borderRadius: 14, backgroundColor: '#F4F1FF', alignItems: 'center', justifyContent: 'center', gap: 8 },
});
