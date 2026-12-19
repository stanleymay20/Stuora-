import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { supabase } from './backend/supabase';
import type { Database } from './backend/database.types';
import StudentFunding from './StudentFunding';
import { useAuth } from './account/AuthProvider';
import { catalogueAccess } from './account/studentAccess';
import { useStudentVerification } from './account/verification';
import { modalAnimation } from './ui/modalAnimation';
import { localeTag, useLanguage } from './i18n/LanguageProvider';
type Benefit = Database['public']['Tables']['student_benefits']['Row'];
// Amounts and dates follow the app language (not the device).
function euro(cents: number, currency: string, locale: string) { return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100); }
function date(value: string, locale: string) { return new Date(value).toLocaleDateString(locale, { timeZone: 'Europe/Berlin' }); }
export default function StudentSavingsOverlay({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { session } = useAuth();
  const { t, language } = useLanguage();
  const locale = localeTag(language);
  const canBrowse = catalogueAccess(session) === 'member';
  // Partner student offers are returned by the server to verified students only.
  const { verifiedStudent } = useStudentVerification(open ? session : null);
  const [funding, setFunding] = useState(false);
  const [filter, setFilter] = useState<'all' | 'subscription' | 'coupon'>('all');
  const [linkError, setLinkError] = useState(false);
  const [benefits, setBenefits] = useState<Benefit[]>([]);
  const [loading, setLoading] = useState(false);
  const [issue, setIssue] = useState(false);
  const [revision, setRevision] = useState(0);
  const [pages, setPages] = useState(1);
  const [more, setMore] = useState(false);
  useEffect(() => { if (!open) { setFunding(false); setPages(1); setFilter('all'); setLinkError(false); } }, [open]);
  useEffect(() => {
    if (!open) return;
    const ac = new AbortController(); setLoading(true); setIssue(false); setBenefits([]);
    const timeout = setTimeout(() => { setIssue(true); setLoading(false); ac.abort(); }, 15000);
    async function load() {
      try {
        // Only offers that have started and not yet expired.
        const now = new Date().toISOString();
        let query = supabase.from('student_benefits').select('*').not('verified_at', 'is', null)
          .or(`ends_at.is.null,ends_at.gt.${now}`);
        if (filter !== 'all') query = query.eq('offer_kind', filter);
        const { data, error } = await query.order('created_at', { ascending: false }).order('id').range(0, pages * 24).abortSignal(ac.signal);
        if (ac.signal.aborted) return;
        if (error) { setIssue(true); return; }
        const started = (data ?? []).filter(b => !b.starts_at || b.starts_at <= now);
        setMore((data?.length ?? 0) > pages * 24); setBenefits(started.slice(0, pages * 24));
      } catch { if (!ac.signal.aborted) setIssue(true); }
      finally { clearTimeout(timeout); if (!ac.signal.aborted) setLoading(false); }
    }
    void load(); return () => { clearTimeout(timeout); ac.abort(); };
  }, [open, pages, revision, filter]);
  return <>
    <Modal aria-label={t(funding ? 'save.funding' : 'save.title')} visible={open} animationType={modalAnimation('slide')} onRequestClose={() => onOpenChange(false)}><SafeAreaView style={styles.safeArea}>
      <View style={styles.header}><View><Text style={styles.eyebrow}>{t('save.eyebrow')}</Text><Text style={styles.title}>{t(funding ? 'save.funding' : 'save.title')}</Text></View><Pressable accessibilityRole="button" accessibilityLabel={t('save.close')} onPress={() => onOpenChange(false)} style={styles.closeButton}><Text style={styles.closeText}>{t('save.closeShort')}</Text></Pressable></View>
      <ScrollView contentContainerStyle={styles.page}>
        {funding && canBrowse && session ? <>
          <Pressable accessibilityRole="button" onPress={() => setFunding(false)}><Text style={styles.closeText}>{t('save.back')}</Text></Pressable>
          <StudentFunding userId={session.user.id} />
        </> : <>
        {/* Scholarships are always available, so they lead; partner offers follow. */}
        {canBrowse && <Pressable accessibilityRole="button" accessibilityLabel={t('save.browseFunding')} onPress={() => setFunding(true)} style={({ pressed }) => [styles.fundingCard, pressed && styles.pressed]}><Text style={styles.fundingTitle}>{t('save.funding')}</Text><Text style={styles.fundingText}>{t('save.fundingText')}</Text></Pressable>}
        <Text style={styles.sectionTitle}>{t('save.partner')}</Text>
        {canBrowse && !verifiedStudent ? <Text testID="savings-verify-hint" style={styles.integrityText}>{t('save.verifyHint')}</Text> : null}
        {benefits.length || filter !== 'all' ? <><View style={styles.integrityCard}><Text style={styles.integrityTitle}>{t('save.verifiedTitle')}</Text><Text style={styles.integrityText}>{t('save.verifiedText')}</Text></View>
        <View style={styles.filterRow}>
          {([['all', 'save.all'], ['subscription', 'save.subscriptions'], ['coupon', 'save.coupons']] as const).map(([value, labelKey]) => (
            <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: filter === value }}
              style={[styles.filterPill, filter === value && styles.filterPillActive]}
              onPress={() => { setPages(1); setFilter(value); setLinkError(false); }}>
              <Text style={styles.filterText}>{t(labelKey)}</Text>
            </Pressable>
          ))}
        </View></> : null}
        {linkError && <Text accessibilityRole="alert">{t('save.linkFailed')}</Text>}
        {loading ? <ActivityIndicator accessibilityLabel={t('save.loading')} /> : issue ? <View><Text accessibilityRole="alert">{t('save.failed')}</Text><Pressable accessibilityRole="button" onPress={() => setRevision(v => v + 1)}><Text style={styles.closeText}>{t('save.retry')}</Text></Pressable></View> : <>
          {!benefits.length ? <Text style={styles.emptyText}>{t('save.empty')}</Text> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={t('save.refreshLabel')} onPress={() => setRevision(v => v + 1)} style={styles.quiet}><Text style={styles.quietText}>{t('save.refresh')}</Text></Pressable>
          {benefits.map(benefit => {
            const priced = benefit.original_price_cents !== null && benefit.student_price_cents !== null;
            const saving = priced ? benefit.original_price_cents! - benefit.student_price_cents! : null;
            return <View key={benefit.id} style={styles.benefitCard}><Text style={styles.benefitTitle}>{benefit.title}</Text><Text style={styles.sponsor}>{t('save.fundedBy', { sponsor: benefit.sponsor_name })}</Text><Text>{benefit.description}</Text><Text>{t('save.verification')}</Text>
              {priced ? <View style={styles.priceRow}><View><Text style={styles.priceLabel}>{t('save.normal')}</Text><Text style={styles.normalPrice}>{euro(benefit.original_price_cents!, benefit.currency, locale)}</Text></View><View><Text style={styles.priceLabel}>{t('save.student')}</Text><Text style={styles.studentPrice}>{euro(benefit.student_price_cents!, benefit.currency, locale)}</Text></View><View><Text style={styles.priceLabel}>{t('save.save')}</Text><Text style={styles.saveValue}>{euro(saving!, benefit.currency, locale)}{benefit.original_price_cents! > 0 ? ` (${Math.round(saving! / benefit.original_price_cents! * 100)}%)` : ''}</Text></View></View> : <Text>{t('save.noComparison')}</Text>}
              <Text>{t('save.eligibility', { text: benefit.eligibility_text || t('save.notProvided') })}</Text><Text>{t('save.validFrom', { date: benefit.starts_at ? date(benefit.starts_at, locale) : t('save.noStart') })}</Text><Text>{t('save.validUntil', { date: benefit.ends_at ? date(benefit.ends_at, locale) : t('save.noEnd') })}</Text><Text selectable>{t('save.terms', { terms: benefit.terms_url || t('save.noTerms') })}</Text>{benefit.sponsor_url ? <Text selectable>{t('save.source', { url: benefit.sponsor_url })}</Text> : null}
              {benefit.subscription_terms && <Text>{t('save.subscriptionTerms', { terms: benefit.subscription_terms })}</Text>}
              {benefit.redemption_instructions && <Text selectable>{benefit.redemption_instructions}</Text>}
              {benefit.redemption_url?.startsWith('https://') && <Pressable accessibilityRole="link"
                onPress={async () => {
                  setLinkError(false);
                  try { await Linking.openURL(benefit.redemption_url!); } catch { setLinkError(true); }
                }}><Text style={styles.closeText}>{t('save.redeem')}</Text></Pressable>}
            </View>;
          })}
          {more ? <Pressable accessibilityRole="button" onPress={() => setPages(v => v + 1)}><Text style={styles.closeText}>{t('save.more')}</Text></Pressable> : null}
        </>}
        </>}
      </ScrollView>
    </SafeAreaView></Modal>
  </>;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F7F7FB' },
  pressed: { opacity: 0.72 },
  header: {
    minHeight: 76,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E8EAF1',
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  eyebrow: { color: '#6D4AFF', fontSize: 11, fontWeight: '900', letterSpacing: 1.2 },
  title: { color: '#10162F', fontSize: 24, fontWeight: '900', letterSpacing: -0.6, marginTop: 2 },
  closeButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 12, backgroundColor: '#F0F1F5' },
  fundingCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E9EAF1', borderRadius: 16, padding: 16, gap: 4, minHeight: 48 },
  fundingTitle: { color: '#11162F', fontSize: 17, fontWeight: '900' },
  fundingText: { color: '#5B34E6', fontSize: 14, fontWeight: '700' },
  emptyText: { color: '#555C72', fontSize: 14, lineHeight: 20 },
  quiet: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  quietText: { color: '#5B34E6', fontWeight: '800', fontSize: 14 },
  closeText: { color: '#10162F', fontWeight: '800' },
  page: { width: '100%', maxWidth: 860, alignSelf: 'center', padding: 18, paddingBottom: 60, gap: 14 },
  summaryCard: { backgroundColor: '#10162F', borderRadius: 22, padding: 20 },
  summaryLabel: { color: '#D5D8E5', fontWeight: '700' },
  summaryValue: { color: '#FFFFFF', fontSize: 36, fontWeight: '900', marginTop: 3, letterSpacing: -1 },
  summaryNote: { color: '#B7A9FF', marginTop: 7, lineHeight: 19, fontSize: 12 },
  integrityCard: { backgroundColor: '#EDFBF5', borderWidth: 1, borderColor: '#BCEBD4', borderRadius: 16, padding: 15 },
  integrityTitle: { color: '#0C724A', fontWeight: '900' },
  integrityText: { color: '#45655A', lineHeight: 20, marginTop: 5, fontSize: 13 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterPill: { backgroundColor: '#F0F1F5', borderRadius: 999, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', marginRight: 8 },
  filterPillActive: { backgroundColor: '#EAE5FF' },
  filterText: { color: '#555C72', fontWeight: '800', fontSize: 13 },
  filterTextActive: { color: '#5B34E6' },
  sectionTitle: { color: '#10162F', fontSize: 19, fontWeight: '900', marginTop: 2 },
  benefitCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E8EAF1', borderRadius: 20, padding: 16, gap: 14 },
  benefitTopRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  iconBox: { width: 48, height: 48, borderRadius: 15, backgroundColor: '#F1EEFF', alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 24 },
  benefitHeading: { flex: 1 },
  benefitCategory: { color: '#6D4AFF', fontWeight: '900', fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.8 },
  benefitTitle: { color: '#10162F', fontWeight: '900', fontSize: 16, marginTop: 2 },
  sponsor: { color: '#667085', fontSize: 11, marginTop: 3 },
  discountBadge: { backgroundColor: '#EDFBF5', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  discountText: { color: '#0C724A', fontWeight: '900', fontSize: 11 },
  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: '#F7F7FB', borderRadius: 15, padding: 12 },
  priceLabel: { color: '#667085', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  normalPrice: { color: '#667085', fontWeight: '800', textDecorationLine: 'line-through', marginTop: 2 },
  studentPrice: { color: '#10162F', fontWeight: '900', fontSize: 18, marginTop: 1 },
  arrow: { color: '#98A2B3', fontSize: 18 },
  saveBox: { alignItems: 'flex-end' },
  saveLabel: { color: '#0C724A', fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  saveValue: { color: '#0C724A', fontWeight: '900', marginTop: 2 },
  metaRow: { gap: 5 },
  metaText: { color: '#667085', fontSize: 12, lineHeight: 17 },
  policyCard: { backgroundColor: '#FFF9E8', borderWidth: 1, borderColor: '#F4E7AF', borderRadius: 16, padding: 16 },
  policyTitle: { color: '#10162F', fontWeight: '900' },
  policyText: { color: '#667085', lineHeight: 20, marginTop: 5, fontSize: 13 },
});