import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { supabase } from '../backend/supabase';
import { useAuth } from '../account/AuthProvider';
import { catalogueAccess } from '../account/studentAccess';
import { features } from '../backend/features';
import { invokeFunction, ServiceError } from '../backend/externalData';
import { euroFromCents, parseBotIntent, safeLike, type BotDomain } from './botCore';
import { modalAnimation } from '../ui/modalAnimation';
import { localeTag, translateKnown, useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';

// Text built here is stored as a message key (translated at render, so it follows a
// language switch); text from the server assistant is shown as received.
type Copy = { key: MessageKey; vars?: Record<string, string | number> } | { raw: string };
type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

// Keyword results keep their parts, so prices and topics follow the app language.
type BotResult = { id: string; title: string; domain: BotDomain;
  description: { raw: string } | { city: string; cents?: number | null; currency?: string | null; topic?: string; text?: string } };
type BotReply = { prompt: string; answer: Copy; results: BotResult[]; domain: BotDomain | null; source: Copy };
type AssistantReply = { sourceLabel: string; answer: string; results: BotResult[]; intent: { domain: BotDomain; city?: string | null; maxPriceCents?: number | null } | null };
type Category = 'Housing' | 'Marketplace' | 'Trips' | 'Jobs' | 'Events' | 'Groups';
const PAGE_SIZE = 6;
const resultCategories: Record<BotDomain, Category> = {
  housing: 'Housing', marketplace: 'Marketplace', jobs: 'Jobs',
  events: 'Events', trips: 'Trips', groups: 'Groups',
};
const listKinds: Record<Exclude<BotDomain, 'groups'>, 'housing'|'marketplace'|'job'|'event'|'trip'> = {
  housing: 'housing', marketplace: 'marketplace', jobs: 'job', events: 'event', trips: 'trip',
};

/** Server-side assistant: an LLM only parses intent; results still come from GISMATE under RLS. */
async function askAssistant(prompt: string, preferredCity: string): Promise<BotReply> {
  const reply = await invokeFunction<AssistantReply>('stuora-assistant', { query: prompt, selectedCity: preferredCity || null });
  const results = Array.isArray(reply.results) ? reply.results.slice(0, PAGE_SIZE).map(r => ({ ...r, description: { raw: String(r.description ?? '') } })) : [];
  // The server's answer sentence is deterministic (intent + result count), so it is rebuilt here from
  // the same parts in the app language; reply.answer (English, legacy brand) is not shown.
  const intent = reply.intent;
  const answer: Copy = !intent?.domain ? { key: 'bot.guidance' } : {
    key: results.length ? (results.length === 1 ? 'bot.matchOne' : 'bot.matchMany') : 'bot.none',
    vars: { n: results.length, city: intent.city ?? '', domain: intent.domain, budget: typeof intent.maxPriceCents === 'number' ? 1 : 0 },
  };
  return { prompt, answer, results, domain: intent?.domain ?? null, source: { raw: String(reply.sourceLabel ?? 'GISMATE') } };
}

async function searchStuora(prompt: string, signal: AbortSignal, preferredCity = '', student = true): Promise<BotReply> {
  const intent = parseBotIntent(prompt);
  // A trip destination ("Reise nach Prag") is searched on its own: the profile's city is
  // not silently imposed as the departure; an explicit departure ("von Berlin") is.
  const city = intent.city || (intent.destination ? '' : preferredCity.trim());
  const keyword: Copy = { key: 'bot.sourceKeyword' };
  if (!intent.domain) return { prompt, answer: { key: 'bot.guidance' }, results: [], domain: null, source: keyword };
  // The server returns no student content to anyone else; say why instead of "no results".
  if (!student) return { prompt, results: [], domain: intent.domain, source: keyword, answer: { key: 'bot.membersOnly' } };
  let results: BotResult[] = [];
  if (intent.domain === 'groups') {
    let query = supabase.from('student_groups')
      .select('id,name,city,topic,description')
      .order('created_at', { ascending: false }).order('id').limit(PAGE_SIZE)
      .abortSignal(signal);
    if (city) query = query.ilike('city', '%' + safeLike(city) + '%');
    if (intent.search) query = query.ilike('name', '%' + safeLike(intent.search) + '%');
    const { data, error } = await query;
    if (error) throw error;
    results = (data ?? []).map(group => ({
      id: group.id, title: group.name, domain: 'groups',
      description: { topic: group.topic, city: group.city, text: group.description ? group.description.slice(0, 100) : '' },
    }));
  } else {
    let query = supabase.from('listings')
      .select(intent.destination ? 'id,kind,title,city,price_cents,currency,trip_details!inner(destination)' : 'id,kind,title,city,price_cents,currency')
      .eq('kind', listKinds[intent.domain]).eq('status', 'active')
      .order('created_at', { ascending: false }).order('id').limit(PAGE_SIZE)
      .abortSignal(signal);
    if (city) query = query.ilike('city', '%' + safeLike(city) + '%');
    if (intent.destination) query = query.ilike('trip_details.destination', '%' + safeLike(intent.destination) + '%');
    if (intent.maxPriceCents !== null) query = query.lte('price_cents', intent.maxPriceCents);
    if (intent.search) query = query.ilike('title', '%' + safeLike(intent.search) + '%');
    const { data, error } = await query;
    if (error) throw error;
    results = ((data ?? []) as unknown as { id: string; title: string; city: string; price_cents: number | null; currency: string | null }[]).map(listing => ({
      id: listing.id, title: listing.title, domain: intent.domain!,
      description: intent.domain === 'housing' || intent.domain === 'marketplace'
        ? { city: listing.city, cents: listing.price_cents, currency: listing.currency } : { city: listing.city },
    }));
  }
  // Parts are message keys too ({area}, {budget}, {what}); see renderCopy. A trip
  // destination gives "from X to Y" / "to Y" instead of "in X".
  const vars = { n: results.length, city, destination: intent.destination ?? '', domain: intent.domain, budget: intent.maxPriceCents !== null ? 1 : 0 };
  return {
    prompt, results, domain: intent.domain, source: keyword,
    answer: { key: results.length ? (results.length === 1 ? 'bot.matchOne' : 'bot.matchMany') : 'bot.none', vars },
  };
}

/** Message key + parts -> text in the app language. */
function renderCopy(copy: Copy, t: T): string {
  if ('raw' in copy) return copy.raw;
  const v = copy.vars ?? {};
  if (copy.key === 'bot.matchOne' || copy.key === 'bot.matchMany' || copy.key === 'bot.none') {
    const domain = String(v.domain) as BotDomain;
    return t(copy.key, {
      n: v.n ?? 0,
      what: t(`${copy.key === 'bot.none' ? 'bot.label' : 'bot.plural'}.${domain}` as MessageKey),
      area: v.destination
        ? (v.city ? t('bot.areaFromTo', { city: String(v.city), destination: String(v.destination) }) : t('bot.areaTo', { destination: String(v.destination) }))
        : v.city ? t('bot.area', { city: String(v.city) }) : '',
      budget: v.budget ? t('bot.budget') : '',
    });
  }
  return t(copy.key, v);
}
function priceText(cents: number | null | undefined, currency: string | null | undefined, locale: string, t: T): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return t('bot.noPrice');
  try { return new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'EUR' }).format(cents / 100); }
  catch { return euroFromCents(cents, currency ?? null); }
}

function Action({ title, label, onPress, subtle = false, disabled = false }: {
  title: string; label?: string; onPress: () => void; subtle?: boolean; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.action, subtle && styles.subtle, disabled && (subtle ? styles.disabled : styles.actionDisabled), pressed && styles.pressed]}>
    <Text style={[styles.actionText, subtle && styles.subtleText, disabled && !subtle && styles.actionDisabledText]}>{label ?? title}</Text>
  </Pressable>;
}

export default function StuoraBotOverlay({ open, preferredCity = '', onClose, onNavigate }: {
  open: boolean; preferredCity?: string; onClose: () => void; onNavigate: (category: Category) => void;
}) {
  const { width } = useWindowDimensions();
  const desktop = width >= 960;
  const { session } = useAuth();
  const { t, language } = useLanguage();
  const groupTopic = (topic: string) => ['Study', 'University', 'Housing', 'Career', 'Travel', 'Culture', 'Hobbies', 'Other'].includes(topic) ? t(`group.topic.${topic}` as MessageKey) : topic;
  const describe = (d: BotResult['description']) => 'raw' in d ? d.raw
    : [d.topic ? groupTopic(d.topic) : '', d.city, d.cents !== undefined ? priceText(d.cents, d.currency, localeTag(language), t) : '', d.text ?? ''].filter(Boolean).join(' · ');
  const useAssistant = features.aiAssistant && !!session;
  const student = catalogueAccess(session) === 'member';
  const [input, setInput] = useState('');
  const [replies, setReplies] = useState<BotReply[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Copy | null>(null);
  const requests = useRef(0);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    if (open) return;
    controller.current?.abort();
    controller.current = null;
    setBusy(false); setInput(''); setFailure(null); setReplies([]);
    requests.current = 0;
  }, [open]);

  async function submit(prompt = input) {
    const text = prompt.trim().slice(0, 200);
    if (!text || busy) return;
    if (requests.current >= 15) {
      setFailure({ key: 'bot.sessionLimit' });
      return;
    }
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 12000);
    controller.current = ac;
    requests.current += 1; setBusy(true); setFailure(null);
    try {
      let reply: BotReply;
      if (useAssistant) {
        try { reply = await askAssistant(text, preferredCity); }
        catch (error) {
          // The server's own rate-limit text (English for now).
          if (error instanceof ServiceError && error.code === 'RATE_LIMIT') { setFailure({ raw: translateKnown(language, error.message) }); return; }
          // Any other assistant failure falls back to the on-device keyword search,
          // and the label says why so operators can diagnose configuration.
          reply = await searchStuora(text, ac.signal, preferredCity, student);
          const why = error instanceof ServiceError ? error.code : 'UNAVAILABLE';
          reply = { ...reply, source: { key: 'bot.sourceFallback', vars: { code: why } } };
        }
      } else reply = await searchStuora(text, ac.signal, preferredCity, student);
      if (ac.signal.aborted) return;
      setReplies(old => [...old.slice(-9), reply]); setInput('');
    } catch {
      if (!ac.signal.aborted) setFailure({ key: 'bot.failed' });
      else setFailure({ key: 'bot.timeout' });
    } finally {
      clearTimeout(timer);
      if (controller.current === ac) controller.current = null;
      setBusy(false);
    }
  }

  const navigate = (domain: BotDomain) => { onClose(); onNavigate(resultCategories[domain]); };
  // Suggestions are sent as typed, so the parser understands them in either language.
  const suggestions = [
    preferredCity ? t('bot.suggestHousingIn', { city: preferredCity }) : t('bot.suggestHousing'),
    preferredCity ? t('bot.suggestJobsIn', { city: preferredCity }) : t('bot.suggestJobs'),
    preferredCity ? t('bot.suggestGroupsIn', { city: preferredCity }) : t('bot.suggestGroups'),
  ];
  const category = (domain: BotDomain) => t(`category.${resultCategories[domain]}` as MessageKey);
  return <Modal aria-label="GISMATE Bot" visible={open} animationType={modalAnimation(desktop ? 'fade' : 'slide')} transparent={desktop} onRequestClose={onClose}>
    <View style={[styles.modalHost, desktop && styles.desktopModalHost]}>
      {desktop ? <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('bot.dismiss')}
        onPress={onClose}
        style={styles.desktopBackdropButton}
      /> : null}
      <SafeAreaView testID="stuora-bot-panel" style={[styles.safeArea, desktop && styles.desktopPanel]}>
      <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <Image source={require('../../assets/stuora-bot.webp')} style={styles.avatar}
          accessibilityLabel={t('bot.mascot')} />
        <View style={styles.headerCopy}>
          <Text style={styles.title}>GISMATE Bot</Text>
          <Text style={styles.eyebrow}>{t('bot.eyebrow')}</Text>
        </View>
        <Action title={t('bot.close')} label={t('bot.closeShort')} subtle onPress={onClose} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body} style={styles.scroll}>
        <Text style={styles.welcome}>{t('bot.welcome')}</Text>
        {!replies.length ? <View style={styles.suggestionBox}>
          <Text style={styles.sectionTitle}>{t('bot.try')}</Text>
          {suggestions.map(s => <Action key={s} title={s} subtle disabled={busy} onPress={() => void submit(s)} />)}
        </View> : null}
        {replies.map((reply, index) => <View key={index} style={styles.exchange}>
          <Text style={styles.question}>{reply.prompt}</Text>
          <Text style={styles.answer}>{renderCopy(reply.answer, t)}</Text>
          <Text style={styles.source}>{t('bot.answeredBy', { source: renderCopy(reply.source, t) })}</Text>
          {reply.results.map(r => <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={t('bot.openResult', { category: category(r.domain), title: r.title })}
            onPress={() => navigate(r.domain)} style={({ pressed }) => [styles.result, pressed && styles.pressed]}>
            <Text style={styles.resultTitle}>{r.title}</Text>
            <Text style={styles.resultDescription}>{describe(r.description)}</Text>
          </Pressable>)}
          {reply.domain ? <Action title={t('bot.explore', { category: category(reply.domain) })} onPress={() => navigate(reply.domain!)} /> : null}
        </View>)}
        {failure ? <Text style={styles.error} accessibilityRole="alert">{renderCopy(failure, t)}</Text> : null}
        {busy ? <ActivityIndicator accessibilityLabel={t('bot.searching')} /> : null}
        <Text style={styles.disclaimer}>{t(useAssistant ? 'bot.disclaimerAi' : 'bot.disclaimer')}</Text>
      </ScrollView>
      <View style={styles.composer}>
        <TextInput accessibilityLabel={t('bot.ask')} value={input} onChangeText={value => { setInput(value); if (failure) setFailure(null); }}
          placeholder={t('bot.placeholder')} placeholderTextColor="#646B80"
          maxLength={200} style={styles.input} multiline />
        <Action title={t('bot.ask')} label={t('bot.askShort')} onPress={() => void submit()} disabled={busy || !input.trim()} />
      </View>
      </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  modalHost: { flex: 1 },
  desktopModalHost: {
    alignItems: 'flex-end', justifyContent: 'flex-end', padding: 26,
    backgroundColor: 'rgba(17,22,47,0.24)',
  },
  safeArea: { flex: 1, backgroundColor: '#F8F8FC' },
  keyboard: { flex: 1, minHeight: 0 },
  desktopBackdropButton: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 0 },
  desktopPanel: {
    position: 'relative', zIndex: 1, flex: 1, minHeight: 0,
    width: 480, maxWidth: '100%', maxHeight: 780,
    borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: '#E3E3EF',
    shadowColor: '#11162F', shadowOpacity: 0.22,
    shadowRadius: 24, shadowOffset: { width: 0, height: 14 }, elevation: 16,
  },
  header: { backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 10,
    borderBottomWidth: 1, borderBottomColor: '#E8E8F1', padding: 14 },
  avatar: { width: 49, height: 49, borderRadius: 16, backgroundColor: '#EEE9FF' },
  headerCopy: { flex: 1, minWidth: 60, gap: 2 },
  title: { fontSize: 20, fontWeight: '900', color: '#11162F' },
  eyebrow: { fontSize: 13, color: '#555C72' },
  source: { fontSize: 12, color: '#555C72', fontWeight: '700' },
  scroll: { flex: 1 },
  body: { width: '100%', maxWidth: 750, alignSelf: 'center', padding: 16, paddingBottom: 40, gap: 15 },
  welcome: { color: '#252B4A', fontSize: 14, lineHeight: 22, padding: 14, borderRadius: 15, backgroundColor: '#EEE9FF' },
  suggestionBox: { gap: 8, paddingVertical: 8 },
  sectionTitle: { fontSize: 15, color: '#11162F', fontWeight: '900' },
  exchange: { gap: 10, padding: 15, backgroundColor: '#FFFFFF', borderRadius: 17, borderWidth: 1, borderColor: '#E8E8F1' },
  question: { color: '#5B34E6', fontWeight: '900', fontSize: 14 },
  answer: { color: '#252B4A', lineHeight: 22, fontSize: 15 },
  result: { backgroundColor: '#FAFAFD', borderRadius: 12, padding: 12, gap: 4, minHeight: 48 },
  resultTitle: { fontWeight: '900', color: '#11162F', fontSize: 15 },
  resultDescription: { color: '#555C72', fontSize: 13, lineHeight: 19 },
  disclaimer: { color: '#555C72', fontSize: 13, lineHeight: 19 },
  composer: { borderTopWidth: 1, borderTopColor: '#E8E8F1', backgroundColor: '#FFFFFF', padding: 12, gap: 9, flexDirection: 'row', alignItems: 'flex-end' },
  input: { flex: 1, minHeight: 48, maxHeight: 94, borderRadius: 13, borderWidth: 1,
    borderColor: '#DEDEE9', backgroundColor: '#FFFFFF', padding: 11, color: '#11162F', fontSize: 15 },
  action: { minHeight: 48, borderRadius: 11, backgroundColor: '#7048FF', paddingVertical: 11, paddingHorizontal: 14,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  subtle: { backgroundColor: '#EEE9FF' },
  actionText: { fontSize: 14, color: '#FFFFFF', fontWeight: '800' },
  subtleText: { color: '#5B34E6' },
  disabled: { opacity: 0.45 },
  actionDisabled: { backgroundColor: '#E9EAF1' },
  actionDisabledText: { color: '#555C72' },
  pressed: { opacity: 0.75 },
  error: { color: '#B21F44', fontWeight: '700', fontSize: 12 },
});
