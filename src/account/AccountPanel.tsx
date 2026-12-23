import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { StuoraMark } from '../ui/Brand';
import { supabase } from '../backend/supabase';
import { useAuth } from './AuthProvider';
import { credentialsError, emailError, newPasswordError, profileError } from './validation';
import { stuoraAuthError } from './authCopy';
import AccountDataControls from './AccountDataControls';
import { setDeletionNotice, useDeletionNotice } from './deletionOutcome';
import { LegalLinks, type LegalDocument } from '../legal/LegalPage';
import { ActivityReviewQueue, ModerationNotices, ModerationQueue } from '../moderation/ModerationQueue';
import { SuspensionClosedListings } from '../moderation/SuspensionClosedListings';
import { AdminPanel } from '../admin/AdminPanel';
import { catalogueAccess } from './studentAccess';
import { useStudentVerification } from './verification';
import UniversityVerification from './UniversityVerification';
import { useLanguage } from '../i18n/LanguageProvider';
import type { MessageKey } from '../i18n/messages';

const authRedirectUrl = () => Platform.OS === 'web' && typeof window !== 'undefined'
  ? window.location.origin
  : 'stuora://auth-callback';

// Any confirmed email is a member (private.is_member_account). Verified-student
// status is a separate server entitlement (private.is_verified_student).
function studentAccessLabel(session: Parameters<typeof catalogueAccess>[0], status: string | null | undefined, verifiedStudent: boolean): MessageKey {
  if (catalogueAccess(session) !== 'member') return 'account.access.unconfirmed';
  if (status === 'rejected') return 'account.access.removed';
  return verifiedStudent ? 'account.access.verified' : 'account.access.optional';
}

export default function AccountPanel({ onLegal }: { onLegal?: (doc: LegalDocument) => void } = {}) {
  const { session, initializing, profile, profileLoading, recoveryMode, error, reloadProfile, finishRecovery } = useAuth();
  const { t } = useLanguage();
  const canEnableDiscovery = catalogueAccess(session) === 'member';
  const verification = useStudentVerification(session);
  const [signup, setSignup] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [bio, setBio] = useState('');
  const [discoverable, setDiscoverable] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  // Review of #154: everything account-specific is stored WITH the account it belongs to and only used
  // when that account is the one rendering. A direct switch A -> B (another tab, no sign-out between)
  // therefore never renders A's roles, staff view or attention counts, not even for one commit,
  // before any effect runs. The subtrees below are also keyed by user, so they remount on a switch.
  const userId = session?.user.id ?? '';
  const [roles, setRoles] = useState({ user: '', moderator: false, admin: false });
  const isModerator = roles.user === userId && userId !== '' && roles.moderator;
  const isAdmin = roles.user === userId && userId !== '' && roles.admin;
  // U-06: what needs the member now, and the separate staff view (never shown to ordinary members).
  const [attention, setAttention] = useState({ user: '', notices: 0, republish: 0 });
  const attentionFor = attention.user === userId ? attention : { notices: 0, republish: 0 };
  const [staffFor, setStaffFor] = useState('');
  const staffView = staffFor !== '' && staffFor === userId;
  const onNoticeCount = useCallback((n: number) => setAttention(a => ({ ...(a.user === userId ? a : { republish: 0 }), user: userId, notices: n })), [userId]);
  const onRepublishCount = useCallback((n: number) => setAttention(a => ({ ...(a.user === userId ? a : { notices: 0 }), user: userId, republish: n })), [userId]);
  const consentedDiscovery = !!(profile?.is_discoverable && profile.discoverable_consented_at);
  const legacyDiscovery = !!(profile?.is_discoverable && !profile.discoverable_consented_at);
  const [busy, setBusy] = useState(false);
  // Message keys ('' when empty), translated at render so a language switch updates them.
  const [notice, setNotice] = useState<MessageKey | ''>('');
  const deletionNotice = useDeletionNotice();
  const [issue, setIssue] = useState<MessageKey | ''>('');
  // Preserve the password-reset confirmation across the forced SIGNED_OUT event.
  const preserveRecoveryNotice = useRef(false);
  // A local one-minute hold prevents accidental repeat requests. The Auth
  // provider independently enforces its server-side delivery limits.
  const lastConfirmationRequest = useRef(0);

  useEffect(() => {
    setName(profile?.display_name ?? ''); setCity(profile?.city ?? '');
    setBio(profile?.bio ?? ''); setDiscoverable(!!(profile?.is_discoverable && profile.discoverable_consented_at));
  }, [profile]);
  useEffect(() => {
    setPassword(''); setNewPassword(''); setConfirmPassword('');
    if (!preserveRecoveryNotice.current) setNotice('');
    setIssue('');
    if (session) { setForgot(false); preserveRecoveryNotice.current = false; }
    setStaffFor('');
    let current = true;
    const id = session?.user.id ?? '';
    setRoles({ user: id, moderator: false, admin: false });
    if (id) {
      void Promise.all([supabase.rpc('am_i_moderator'), supabase.rpc('am_i_platform_admin')]).then(([m, a]) => {
        // A late answer for a previous account is ignored (and could not be used anyway: roles.user).
        if (current) setRoles({ user: id, moderator: m.data === true, admin: a.data === true });
      }, () => { if (current) setRoles({ user: id, moderator: false, admin: false }); });
    }
    return () => { current = false; };
  }, [session?.user.id]);
  // Revalidate the roles whenever the staff view is opened or the app returns while it is open.
  const [checkingStaff, setCheckingStaff] = useState(false);
  async function openStaff() {
    const id = userId;
    if (!id) return;
    setCheckingStaff(true);
    try {
      const [m, a] = await Promise.all([supabase.rpc('am_i_moderator'), supabase.rpc('am_i_platform_admin')]);
      const next = { user: id, moderator: m.data === true, admin: a.data === true };
      setRoles(current => current.user === id ? next : current);
      if (next.moderator || next.admin) setStaffFor(id);
    } catch { /* keep the ordinary account view */ } finally { setCheckingStaff(false); }
  }
  useEffect(() => {
    if (!staffView) return;
    const id = userId;
    const sub = AppState.addEventListener('change', next => {
      if (next !== 'active') return;
      void Promise.all([supabase.rpc('am_i_moderator'), supabase.rpc('am_i_platform_admin')]).then(([m, a]) => {
        const roleNow = { user: id, moderator: m.data === true, admin: a.data === true };
        setRoles(current => current.user === id ? roleNow : current);
        if (!roleNow.moderator && !roleNow.admin) setStaffFor('');
      }, () => { /* keep the last known roles; every action is still checked by the server */ });
    });
    return () => sub.remove();
  }, [staffView, userId]);

  async function authenticate() {
    const validation = credentialsError(email, password, signup);
    if (validation) { setIssue(validation); return; }
    if (signup && (!ageConfirmed || !termsAccepted)) {
      setIssue('account.ageAndTerms');
      return;
    }
    setBusy(true); setIssue(''); setNotice('');
    try {
      const result = signup
        ? await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: authRedirectUrl() } })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) { setIssue(stuoraAuthError(result.error, signup ? 'sign-up' : 'sign-in')); return; }
      setPassword('');
      if (signup && !result.data.session) {
        // Supabase hides whether the address already has an account (anti-enumeration).
        setNotice('account.checkEmail');
        setSignup(false);
      }
    } catch { setIssue('account.offline'); }
    finally { setBusy(false); }
  }

  async function requestRecovery() {
    const validation = emailError(email);
    if (validation) { setIssue(validation); return; }
    setBusy(true); setIssue(''); setNotice('');
    try {
      const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: authRedirectUrl() });
      if (recoveryError) {
        setIssue('account.resetFailed');
        return;
      }
      // Keep this response neutral so the UI does not disclose whether an address is registered.
      setNotice('account.resetSent');
    } catch { setIssue('account.offline'); }
    finally { setBusy(false); }
  }

  async function resendConfirmation() {
    const validation = emailError(email);
    if (validation) { setIssue(validation); return; }
    // The action is available even after a reload or another device login;
    // email confirmation state must not be stored as a public client flag.
    if (Date.now() - lastConfirmationRequest.current < 60_000) {
      setIssue('');
      setNotice('account.resendWait');
      return;
    }
    setBusy(true); setIssue(''); setNotice('');
    // Apply the local cooldown before the request to prevent double-click
    // retries if the connection fails or the backend rate-limits delivery.
    lastConfirmationRequest.current = Date.now();
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: authRedirectUrl() },
      });
      if (resendError) {
        // Do not reveal whether this address belongs to an existing account.
        setNotice('account.resendError');
      } else {
        setNotice('account.resendSent');
      }
    } catch {
      setIssue('account.offlineLater');
    } finally { setBusy(false); }
  }

  async function updateRecoveredPassword() {
    const validation = newPasswordError(newPassword, confirmPassword);
    if (validation) { setIssue(validation); return; }
    setBusy(true); setIssue(''); setNotice('');
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) {
        setIssue('account.passwordUpdateFailed');
        return;
      }
      setNewPassword(''); setConfirmPassword('');
      // Recovery grants a temporary authenticated session. Revoke it so a
      // copied or unattended recovery link cannot leave the account signed in.
      preserveRecoveryNotice.current = true;
      finishRecovery();
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) {
        setIssue('account.passwordChangedSignOutFailed');
        return;
      }
      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.hash) {
        window.history.replaceState({}, '', window.location.pathname + window.location.search);
      }
      setNotice('account.passwordUpdated');
    } catch { setIssue('account.passwordOffline'); }
    finally { setBusy(false); }
  }

  async function save() {
    if (!session || error || profileLoading) return;
    const validation = profileError(name, city, bio);
    if (validation) { setIssue(validation); return; }
    setBusy(true); setIssue(''); setNotice('');
    // Gen-3 audit R-04: discovery changes go through set_profile_discovery,
    // which records when consent was given; the column is not client-writable.
    const values = { display_name: name.trim(), city: city.trim(), bio: bio.trim() };
    try {
      const query = profile
        ? supabase.from('profiles').update(values).eq('id', session.user.id)
        : supabase.from('profiles').insert({ id: session.user.id, ...values, is_discoverable: canEnableDiscovery && discoverable });
      const result = await query.select('*').single();
      if (result.error) { setIssue('account.profileSaveFailed'); return; }
      if (profile && (canEnableDiscovery && discoverable) !== consentedDiscovery) {
        const { error: consentError } = await supabase.rpc('set_profile_discovery', { p_discoverable: canEnableDiscovery && discoverable });
        if (consentError) { reloadProfile(); setIssue('account.discoverySaveFailed'); return; }
      }
      reloadProfile();
      setNotice('account.profileSaved');
    } catch { setIssue('account.profileOffline'); }
    finally { setBusy(false); }
  }

  async function resolveLegacyDiscovery(keep: boolean) {
    setBusy(true); setIssue(''); setNotice('');
    const { error: consentError } = await supabase.rpc('set_profile_discovery', { p_discoverable: keep });
    setBusy(false);
    if (consentError) { setIssue('account.choiceFailed'); return; }
    reloadProfile();
    setNotice(keep ? 'account.discoverableAgain' : 'account.staysPrivate');
  }

  async function logout() {
    setBusy(true); setIssue('');
    try {
      const { error: logoutError } = await supabase.auth.signOut({ scope: 'local' });
      if (logoutError) setIssue('account.signOutFailed');
    } catch { setIssue('account.signOutOffline'); }
    finally { setBusy(false); }
  }

  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy || disabled} onPress={action} style={[styles.button, (busy || disabled) && styles.disabled]}><Text style={styles.buttonText}>{busy ? t('account.pleaseWait') : label}</Text></Pressable>
  );

  if (initializing) return <View style={styles.card}><ActivityIndicator /><Text>{t('account.restoring')}</Text></View>;

  if (session && recoveryMode) return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>{t('account.newPasswordTitle')}</Text>
    <Text style={styles.description}>{t('account.newPasswordIntro')}</Text>
    {issue ? <Text accessibilityRole="alert" style={styles.error}>{t(issue as MessageKey)}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{t(notice as MessageKey)}</Text> : null}
    <Text style={styles.label}>{t('account.newPassword')}</Text>
    <TextInput accessibilityLabel={t('account.newPassword')} autoComplete="new-password" secureTextEntry value={newPassword} onChangeText={setNewPassword} editable={!busy} style={styles.input} />
    <Text style={styles.label}>{t('account.confirmNewPassword')}</Text>
    <TextInput accessibilityLabel={t('account.confirmNewPassword')} autoComplete="new-password" secureTextEntry value={confirmPassword} onChangeText={setConfirmPassword} editable={!busy} style={styles.input} />
    {button(t('account.updatePassword'), () => void updateRecoveredPassword())}
    <Text style={styles.description}>{t('account.passwordHint')}</Text>
  </View>;

  return <View style={styles.card}>
    {session && profile ? <View style={styles.passportHeader}>
      <View style={styles.passportAvatar}><Text style={styles.passportInitial}>{profile.display_name.charAt(0).toUpperCase()}</Text></View>
      <View style={styles.passportInfo}>
        <Text style={styles.passportName}>{profile.display_name}</Text>
        <Text style={styles.passportMeta}>{profile.city} · {t(studentAccessLabel(session, profile.student_status, verification.verifiedStudent))}</Text>
        {profile.bio ? <Text style={styles.passportBio}>{profile.bio}</Text> : null}
      </View>
    </View> : null}
    {/* A small brand row keeps the sign-in form on the first screen of a phone. */}
    {!session ? <View style={styles.welcome}><StuoraMark size={36} /><Text style={styles.welcomeSubtitle}>{t('account.tagline')}</Text></View> : null}
    <Text accessibilityRole="header" style={styles.heading}>{t(session ? 'account.passport' : forgot ? 'account.resetTitle' : signup ? 'account.signupTitle' : 'account.welcome')}</Text>
    <Text style={styles.description}>{t(session ? 'account.passportIntro' : forgot ? 'account.resetIntro' : 'account.signinIntro')}</Text>
    {(issue || error) ? <Text accessibilityRole="alert" style={styles.error}>{t((issue || error) as MessageKey)}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{t(notice as MessageKey)}</Text> : null}
    {deletionNotice ? <Text accessibilityRole="alert" style={deletionNotice === 'data.deleted' ? styles.notice : styles.error}>{t(deletionNotice)}</Text> : null}
    {!session ? <>
      <Text style={styles.label}>{t('account.email')}</Text>
      <TextInput accessibilityLabel={t('account.email')} autoComplete="email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} editable={!busy} style={styles.input} />
      {forgot ? <>
        {button(t('account.sendReset'), () => void requestRecovery())}
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setForgot(false); setIssue(''); setNotice(''); }}><Text style={styles.link}>{t('account.backToSignin')}</Text></Pressable>
      </> : <>
        <Text style={styles.label}>{t('account.password')}</Text>
        <TextInput accessibilityLabel={t('account.password')} autoComplete={signup ? 'new-password' : 'current-password'} secureTextEntry value={password} onChangeText={setPassword} editable={!busy} style={styles.input} />
        {signup ? <>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: ageConfirmed }} aria-checked={ageConfirmed} accessibilityLabel={t('account.age')} disabled={busy} onPress={() => setAgeConfirmed(v => !v)} style={styles.check}>
            <Text style={styles.checkText}>{ageConfirmed ? '☑' : '☐'} {t('account.age')}</Text>
          </Pressable>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: termsAccepted }} aria-checked={termsAccepted} accessibilityLabel={t('account.terms')} disabled={busy} onPress={() => setTermsAccepted(v => !v)} style={styles.check}>
            <Text style={styles.checkText}>{termsAccepted ? '☑' : '☐'} {t('account.terms')}</Text>
          </Pressable>
        </> : null}
        {button(t(signup ? 'account.createAccount' : 'account.signIn'), () => void authenticate())}
        {!signup ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setForgot(true); setIssue(''); setNotice(''); setPassword(''); }}><Text style={styles.link}>{t('account.forgot')}</Text></Pressable> : null}
        {!signup ? <Pressable accessibilityRole="button" accessibilityLabel={t('account.resendLabel')} disabled={busy} onPress={() => void resendConfirmation()}><Text style={styles.link}>{t('account.resend')}</Text></Pressable> : null}
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setSignup(v => !v); setForgot(false); setIssue(''); setNotice(''); }}><Text style={styles.link}>{t(signup ? 'account.haveAccount' : 'account.newHere')}</Text></Pressable>
      </>}
    </> : <>
      <Text style={styles.description}>{session.user.email}</Text>
      {/* The access line already sits in the profile header once a profile exists. */}
      {!profile ? <Text style={styles.trust}>{t(studentAccessLabel(session, null, verification.verifiedStudent))}</Text> : null}
      {staffView && (isModerator || isAdmin) ? <View key={`staff-${userId}`} style={styles.staffArea} testID="staff-area">
        <Pressable accessibilityRole="button" onPress={() => setStaffFor('')} style={styles.staffBack}><Text style={styles.staffBackText}>{t('staff.back')}</Text></Pressable>
        <Text accessibilityRole="header" aria-level={2} style={styles.sectionLabel}>{t('staff.title')}</Text>
        <Text style={styles.description}>{t('staff.hint')}</Text>
        {isModerator ? <ModerationQueue key={`mq-${userId}`} /> : null}
        {isModerator ? <ActivityReviewQueue key={`ar-${userId}`} /> : null}
        {isAdmin ? <AdminPanel key={`ad-${userId}`} /> : null}
      </View> : <>
      {/* U-06: one place for what needs the member now. Hidden when there is nothing to do. */}
      <View key={`attention-${userId}`} testID="needs-attention" style={(legacyDiscovery || attentionFor.notices || attentionFor.republish) ? styles.attention : undefined}>
        {(legacyDiscovery || attentionFor.notices || attentionFor.republish) ? <Text accessibilityRole="header" aria-level={2} style={styles.attentionTitle}>{t('attention.title')}</Text> : null}
        {legacyDiscovery ? (
          <View style={styles.banner} testID="legacy-discovery-banner">
            <Text style={styles.bannerText}>{t('account.legacyDiscovery')}</Text>
            <View style={styles.bannerActions}>
                <Pressable accessibilityRole="button" disabled={busy || !canEnableDiscovery} onPress={() => void resolveLegacyDiscovery(true)} style={styles.bannerPrimary}><Text style={styles.bannerPrimaryText}>{t('account.showProfile')}</Text></Pressable>
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => void resolveLegacyDiscovery(false)} style={styles.bannerSecondary}><Text style={styles.bannerSecondaryText}>{t('account.keepPrivate')}</Text></Pressable>
            </View>
          </View>
        ) : null}
        <ModerationNotices key={`notices-${userId}`} userId={session.user.id} onCount={onNoticeCount} />
        <SuspensionClosedListings key={session.user.id} userId={session.user.id} onCount={onRepublishCount} />
      </View>
      {isModerator || isAdmin ? <Pressable accessibilityRole="button" disabled={checkingStaff} onPress={() => void openStaff()} style={styles.staffEntry} testID="staff-entry">
        <Text style={styles.staffEntryTitle}>{t('staff.open')}</Text>
        <Text style={styles.description}>{t('staff.entryHint')}</Text>
      </Pressable> : null}
      {profileLoading ? <ActivityIndicator /> : error ? button(t('account.retryProfile'), reloadProfile) : <>
        <Text style={styles.sectionLabel}>{t(profile ? 'account.editProfile' : 'account.buildProfile')}</Text>
        <Text style={styles.label}>{t('account.displayName')}</Text>
        <TextInput accessibilityLabel={t('account.displayName')} maxLength={80} value={name} onChangeText={setName} editable={!busy} style={styles.input} />
        <Text style={styles.label}>{t('account.city')}</Text>
        <TextInput accessibilityLabel={t('account.city')} placeholder={t('account.cityPlaceholder')} maxLength={120} value={city} onChangeText={setCity} editable={!busy} style={styles.input} />
        <Text style={styles.label}>{t('account.bioLabel')}</Text>
        <TextInput accessibilityLabel={t('account.bio')} maxLength={600} multiline value={bio} onChangeText={setBio} editable={!busy} style={[styles.input, styles.bio]} />
        <Pressable accessibilityRole="switch" aria-checked={discoverable} accessibilityState={{ checked: discoverable, disabled: busy || (!canEnableDiscovery && !discoverable) }} accessibilityLabel={t('account.discoverableLabel')} disabled={busy || (!canEnableDiscovery && !discoverable)} onPress={() => setDiscoverable(v => !v)} style={styles.switchRow}><View style={[styles.switchTrack, discoverable && styles.switchTrackOn]}><View style={[styles.switchThumb, discoverable && styles.switchThumbOn]} /></View><Text style={styles.switchText}>{t('account.discoverableText')}</Text></Pressable>
        <Text style={styles.description}>{t(canEnableDiscovery ? 'account.discoveryInfo' : 'account.discoveryNeedsEmail')}</Text>
        {button(t(profile ? 'account.saveProfile' : 'account.createProfile'), () => void save())}
      </>}
      {profile ? <UniversityVerification state={verification.state} loading={verification.loading} failed={verification.failed} onChanged={() => void verification.reload()} /> : null}
      {/* Keyed by account: a direct switch drops the previous account's form and deletion state. */}
      <AccountDataControls key={`data-${session.user.id}`} userId={session.user.id} />
      </>}
      {/* Sign out is a plain row, apart from Save, so it is not pressed by mistake. */}
      <Pressable accessibilityRole="button" accessibilityLabel={t('account.signOut')} disabled={busy} onPress={() => void logout()} style={({ pressed }) => [styles.signOut, busy && styles.disabled, pressed && styles.pressed]}><Text style={styles.signOutText}>{t('account.signOut')}</Text></Pressable>
    </>}
    {onLegal ? <LegalLinks onNavigate={onLegal} /> : null}
  </View>;
}

const styles = StyleSheet.create({
  passportHeader: { flexDirection: 'row', alignItems: 'center', gap: 18, backgroundColor: '#F7F5FF', padding: 20, borderRadius: 18, borderWidth: 1, borderColor: '#E9E5FF' },
  passportAvatar: { width: 72, height: 72, borderRadius: 26, backgroundColor: '#7048FF', alignItems: 'center', justifyContent: 'center' },
  passportInitial: { fontSize: 34, fontWeight: '900', color: '#FFFFFF' },
  passportInfo: { flex: 1, gap: 6 },
  passportName: { fontSize: 21, fontWeight: '900', color: '#11162F' },
  passportMeta: { fontSize: 13, lineHeight: 19, color: '#555C72', fontWeight: '600' },
  passportBio: { fontSize: 14, lineHeight: 20, color: '#252B4A' },
  welcome: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  welcomeSubtitle: { color: '#555C72', fontSize: 14, fontWeight: '700' },
  attention: { gap: 12, padding: 16, borderRadius: 18, borderWidth: 2, borderColor: '#7048FF', backgroundColor: '#FBFAFF' },
  attentionTitle: { color: '#11162F', fontWeight: '900', fontSize: 18 },
  staffEntry: { gap: 4, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#D5D7E2', backgroundColor: '#F7F8FB', minHeight: 48 },
  staffEntryTitle: { color: '#11162F', fontWeight: '800', fontSize: 15 },
  staffArea: { gap: 14 },
  staffBack: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  staffBackText: { color: '#5B33E6', fontWeight: '800', fontSize: 15 },
  sectionLabel: { color: '#11162F', fontWeight: '900', fontSize: 17, marginTop: 6 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  switchTrack: { width: 46, height: 28, borderRadius: 14, backgroundColor: '#D5D7E2', padding: 3, justifyContent: 'center' },
  switchTrackOn: { backgroundColor: '#7048FF' },
  switchThumb: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF' },
  switchThumbOn: { alignSelf: 'flex-end' },
  switchText: { flex: 1, color: '#11162F', fontSize: 15, fontWeight: '600' },
  signOut: { minHeight: 48, justifyContent: 'center', borderTopWidth: 1, borderTopColor: '#E9EAF1', marginTop: 4 },
  signOutText: { color: '#B42318', fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.72 },
  card: { padding: 24, backgroundColor: '#fff', borderRadius: 20, borderWidth: 1, borderColor: '#E9EAF1', gap: 12 },
  heading: { color: '#11162F', fontSize: 24, fontWeight: '800' },
  description: { color: '#555C72', fontSize: 14, lineHeight: 20 },
  check: { minHeight: 44, justifyContent: 'center' },
  checkText: { color: '#11162F', fontSize: 14 },
  banner: { backgroundColor: '#FFF4D6', borderRadius: 14, padding: 14, gap: 10 },
  bannerText: { color: '#5A3E00', fontSize: 13, lineHeight: 19 },
  bannerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  bannerPrimary: { minHeight: 44, paddingHorizontal: 14, borderRadius: 11, backgroundColor: '#5635E7', justifyContent: 'center' },
  bannerPrimaryText: { color: '#FFFFFF', fontWeight: '800' },
  bannerSecondary: { minHeight: 44, paddingHorizontal: 14, borderRadius: 11, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  bannerSecondaryText: { color: '#4325C9', fontWeight: '800' },
  label: { color: '#11162F', fontWeight: '700' },
  input: { backgroundColor: '#F7F7FB', borderColor: '#E9EAF1', borderWidth: 1, borderRadius: 12, padding: 14, color: '#11162F', fontSize: 16 },
  bio: { minHeight: 90, textAlignVertical: 'top' },
  button: { backgroundColor: '#7048FF', minHeight: 48, paddingHorizontal: 15, justifyContent: 'center', borderRadius: 12, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '800', fontSize: 15 }, disabled: { opacity: 0.45 },
  link: { color: '#5B34E6', minHeight: 44, textAlignVertical: 'center', paddingVertical: 12, fontWeight: '700', fontSize: 14 },
  error: { color: '#B42318', lineHeight: 20 }, notice: { color: '#167348', lineHeight: 20 },
  trust: { color: '#252B4A', fontSize: 13, lineHeight: 20 },
});
