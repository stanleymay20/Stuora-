import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { StuoraMark } from '../ui/Brand';
import { supabase } from '../backend/supabase';
import { useAuth } from './AuthProvider';
import { credentialsError, emailError, newPasswordError, profileError } from './validation';
import { stuoraAuthError } from './authCopy';
import AccountDataControls from './AccountDataControls';
import { LegalLinks, type LegalDocument } from '../legal/LegalPage';
import { ActivityReviewQueue, ModerationNotices, ModerationQueue } from '../moderation/ModerationQueue';
import { AdminPanel } from '../admin/AdminPanel';
import { catalogueAccess } from './studentAccess';
import { useStudentVerification } from './verification';
import UniversityVerification from './UniversityVerification';

const authRedirectUrl = () => Platform.OS === 'web' && typeof window !== 'undefined'
  ? window.location.origin
  : 'stuora://auth-callback';

// Any confirmed email is a member (private.is_member_account). Verified-student
// status is a separate server entitlement (private.is_verified_student).
function studentAccessLabel(session: Parameters<typeof catalogueAccess>[0], status: string | null | undefined, verifiedStudent: boolean) {
  if (catalogueAccess(session) !== 'member') return 'Email not confirmed. Confirm it to use GISMATE.';
  if (status === 'rejected') return 'Member · Student status removed by GISMATE';
  return verifiedStudent ? 'Member · Verified student' : 'Member · Student verification optional';
}

export default function AccountPanel({ onLegal }: { onLegal?: (doc: LegalDocument) => void } = {}) {
  const { session, initializing, profile, profileLoading, recoveryMode, error, reloadProfile, finishRecovery } = useAuth();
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
  const [isModerator, setIsModerator] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const consentedDiscovery = !!(profile?.is_discoverable && profile.discoverable_consented_at);
  const legacyDiscovery = !!(profile?.is_discoverable && !profile.discoverable_consented_at);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [issue, setIssue] = useState('');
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
    setIsModerator(false);
    setIsAdmin(false);
    if (session) {
      void supabase.rpc('am_i_moderator').then(({ data }) => setIsModerator(data === true), () => setIsModerator(false));
      // Display hint only; every administration call is checked on the server.
      void supabase.rpc('am_i_platform_admin').then(({ data }) => setIsAdmin(data === true), () => setIsAdmin(false));
    }
  }, [session?.user.id]);

  async function authenticate() {
    const validation = credentialsError(email, password, signup);
    if (validation) { setIssue(validation); return; }
    if (signup && (!ageConfirmed || !termsAccepted)) {
      setIssue('Confirm that you are at least 16 and accept the terms of use to create an account.');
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
        setNotice('Check your email and confirm your account, then return to GISMATE. Already have an account with this email? Sign in, or use Forgot password.');
        setSignup(false);
      }
    } catch { setIssue('Unable to connect. Please try again.'); }
    finally { setBusy(false); }
  }

  async function requestRecovery() {
    const validation = emailError(email);
    if (validation) { setIssue(validation); return; }
    setBusy(true); setIssue(''); setNotice('');
    try {
      const { error: recoveryError } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: authRedirectUrl() });
      if (recoveryError) {
        setIssue('We could not send a reset link right now. Please wait a moment and retry.');
        return;
      }
      // Keep this response neutral so the UI does not disclose whether an address is registered.
      setNotice('If an account exists for that email, a password reset link has been sent.');
    } catch { setIssue('Unable to connect. Please try again.'); }
    finally { setBusy(false); }
  }

  async function resendConfirmation() {
    const validation = emailError(email);
    if (validation) { setIssue(validation); return; }
    // The action is available even after a reload or another device login;
    // email confirmation state must not be stored as a public client flag.
    if (Date.now() - lastConfirmationRequest.current < 60_000) {
      setIssue('');
      setNotice('Please wait a minute before requesting another confirmation email.');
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
        setNotice('If your account is awaiting confirmation, please check your inbox. You can try again later. Already confirmed? Just sign in, or use Forgot password.');
      } else {
        setNotice('If your account is awaiting confirmation, check your inbox for a new GISMATE email. Already confirmed? Just sign in, or use Forgot password.');
      }
    } catch {
      setIssue('Unable to connect. Please try again later.');
    } finally { setBusy(false); }
  }

  async function updateRecoveredPassword() {
    const validation = newPasswordError(newPassword, confirmPassword);
    if (validation) { setIssue(validation); return; }
    setBusy(true); setIssue(''); setNotice('');
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) {
        setIssue('Your password could not be updated. Request a new recovery link and retry.');
        return;
      }
      setNewPassword(''); setConfirmPassword('');
      // Recovery grants a temporary authenticated session. Revoke it so a
      // copied or unattended recovery link cannot leave the account signed in.
      preserveRecoveryNotice.current = true;
      finishRecovery();
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) {
        setIssue('Password changed, but this device could not sign out. Please sign out manually.');
        return;
      }
      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.hash) {
        window.history.replaceState({}, '', window.location.pathname + window.location.search);
      }
      setNotice('Password updated successfully. Sign in again with your new password.');
    } catch { setIssue('Unable to connect. Your password was not changed.'); }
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
      if (result.error) { setIssue('Your profile could not be saved. Please retry.'); return; }
      if (profile && (canEnableDiscovery && discoverable) !== consentedDiscovery) {
        const { error: consentError } = await supabase.rpc('set_profile_discovery', { p_discoverable: canEnableDiscovery && discoverable });
        if (consentError) { reloadProfile(); setIssue('Your profile was saved, but the discovery setting could not be changed.'); return; }
      }
      reloadProfile();
      setNotice('Your profile has been saved.');
    } catch { setIssue('Unable to connect. Your changes have not been saved.'); }
    finally { setBusy(false); }
  }

  async function resolveLegacyDiscovery(keep: boolean) {
    setBusy(true); setIssue(''); setNotice('');
    const { error: consentError } = await supabase.rpc('set_profile_discovery', { p_discoverable: keep });
    setBusy(false);
    if (consentError) { setIssue('Your choice could not be saved. Please retry.'); return; }
    reloadProfile();
    setNotice(keep ? 'Your profile is discoverable again.' : 'Your profile stays private.');
  }

  async function logout() {
    setBusy(true); setIssue('');
    try {
      const { error: logoutError } = await supabase.auth.signOut({ scope: 'local' });
      if (logoutError) setIssue('Could not sign out. Please retry.');
    } catch { setIssue('Could not sign out. Check your connection.'); }
    finally { setBusy(false); }
  }

  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy || disabled} onPress={action} style={[styles.button, (busy || disabled) && styles.disabled]}><Text style={styles.buttonText}>{busy ? 'Please wait…' : label}</Text></Pressable>
  );

  if (initializing) return <View style={styles.card}><ActivityIndicator /><Text>Restoring your session…</Text></View>;

  if (session && recoveryMode) return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.heading}>Choose a new password</Text>
    <Text style={styles.description}>Your recovery link was accepted. Set a new password to secure your GISMATE account.</Text>
    {issue ? <Text accessibilityRole="alert" style={styles.error}>{issue}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}
    <Text style={styles.label}>New password</Text>
    <TextInput accessibilityLabel="New password" autoComplete="new-password" secureTextEntry value={newPassword} onChangeText={setNewPassword} editable={!busy} style={styles.input} />
    <Text style={styles.label}>Confirm new password</Text>
    <TextInput accessibilityLabel="Confirm new password" autoComplete="new-password" secureTextEntry value={confirmPassword} onChangeText={setConfirmPassword} editable={!busy} style={styles.input} />
    {button('Update password', () => void updateRecoveredPassword())}
    <Text style={styles.description}>Use at least 8 characters. GISMATE never asks you to send your password to another user.</Text>
  </View>;

  return <View style={styles.card}>
    {session && profile ? <View style={styles.passportHeader}>
      <View style={styles.passportAvatar}><Text style={styles.passportInitial}>{profile.display_name.charAt(0).toUpperCase()}</Text></View>
      <View style={styles.passportInfo}>
        <Text style={styles.passportName}>{profile.display_name}</Text>
        <Text style={styles.passportMeta}>{profile.city} · {studentAccessLabel(session, profile.student_status, verification.verifiedStudent)}</Text>
        {profile.bio ? <Text style={styles.passportBio}>{profile.bio}</Text> : null}
      </View>
    </View> : null}
    {/* A small brand row keeps the sign-in form on the first screen of a phone. */}
    {!session ? <View style={styles.welcome}><StuoraMark size={36} /><Text style={styles.welcomeSubtitle}>Student life, all in one place.</Text></View> : null}
    <Text accessibilityRole="header" style={styles.heading}>{session ? 'Your GISMATE Passport' : forgot ? 'Reset your password' : signup ? 'Create your GISMATE account' : 'Welcome to GISMATE'}</Text>
    <Text style={styles.description}>{session ? 'Saved to your account and used on every device.' : forgot ? 'Enter your account email. We will send a secure recovery link if an account exists.' : 'Sign in or create an account with your personal or university email. Some campus features require student verification.'}</Text>
    {(issue || error) ? <Text accessibilityRole="alert" style={styles.error}>{issue || error}</Text> : null}
    {notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text> : null}
    {!session ? <>
      <Text style={styles.label}>Email</Text>
      <TextInput accessibilityLabel="Email" autoComplete="email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} editable={!busy} style={styles.input} />
      {forgot ? <>
        {button('Send password reset link', () => void requestRecovery())}
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setForgot(false); setIssue(''); setNotice(''); }}><Text style={styles.link}>Back to sign in</Text></Pressable>
      </> : <>
        <Text style={styles.label}>Password</Text>
        <TextInput accessibilityLabel="Password" autoComplete={signup ? 'new-password' : 'current-password'} secureTextEntry value={password} onChangeText={setPassword} editable={!busy} style={styles.input} />
        {signup ? <>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: ageConfirmed }} aria-checked={ageConfirmed} accessibilityLabel="I am at least 16 years old" disabled={busy} onPress={() => setAgeConfirmed(v => !v)} style={styles.check}>
            <Text style={styles.checkText}>{ageConfirmed ? '☑' : '☐'} I am at least 16 years old</Text>
          </Pressable>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: termsAccepted }} aria-checked={termsAccepted} accessibilityLabel="I accept the terms of use and have read the privacy notice" disabled={busy} onPress={() => setTermsAccepted(v => !v)} style={styles.check}>
            <Text style={styles.checkText}>{termsAccepted ? '☑' : '☐'} I accept the terms of use and have read the privacy notice</Text>
          </Pressable>
        </> : null}
        {button(signup ? 'Create account' : 'Sign in', () => void authenticate())}
        {!signup ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setForgot(true); setIssue(''); setNotice(''); setPassword(''); }}><Text style={styles.link}>Forgot password?</Text></Pressable> : null}
        {!signup ? <Pressable accessibilityRole="button" accessibilityLabel="Resend confirmation email" disabled={busy} onPress={() => void resendConfirmation()}><Text style={styles.link}>Didn't get your confirmation email? Resend</Text></Pressable> : null}
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setSignup(v => !v); setForgot(false); setIssue(''); setNotice(''); }}><Text style={styles.link}>{signup ? 'Already have an account? Sign in' : 'New here? Create an account'}</Text></Pressable>
      </>}
    </> : <>
      <Text style={styles.description}>{session.user.email}</Text>
      {/* The access line already sits in the profile header once a profile exists. */}
      {!profile ? <Text style={styles.trust}>{studentAccessLabel(session, null, verification.verifiedStudent)}</Text> : null}
      {legacyDiscovery ? (
        <View style={styles.banner} testID="legacy-discovery-banner">
          <Text style={styles.bannerText}>Your profile was set to appear in the directory before GISMATE asked for your confirmation. It is hidden until you choose.</Text>
          <View style={styles.bannerActions}>
            <Pressable accessibilityRole="button" disabled={busy || !canEnableDiscovery} onPress={() => void resolveLegacyDiscovery(true)} style={styles.bannerPrimary}><Text style={styles.bannerPrimaryText}>Show my profile</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void resolveLegacyDiscovery(false)} style={styles.bannerSecondary}><Text style={styles.bannerSecondaryText}>Keep it private</Text></Pressable>
          </View>
        </View>
      ) : null}
      {profileLoading ? <ActivityIndicator /> : error ? button('Retry profile', reloadProfile) : <>
        <Text style={styles.sectionLabel}>{profile ? 'Edit your profile' : 'Build your profile'}</Text>
        <Text style={styles.label}>Display name</Text>
        <TextInput accessibilityLabel="Display name" maxLength={80} value={name} onChangeText={setName} editable={!busy} style={styles.input} />
        <Text style={styles.label}>City</Text>
        <TextInput accessibilityLabel="City" placeholder="Enter your actual city" maxLength={120} value={city} onChangeText={setCity} editable={!busy} style={styles.input} />
        <Text style={styles.label}>Bio (optional)</Text>
        <TextInput accessibilityLabel="Bio" maxLength={600} multiline value={bio} onChangeText={setBio} editable={!busy} style={[styles.input, styles.bio]} />
        <Pressable accessibilityRole="switch" aria-checked={discoverable} accessibilityState={{ checked: discoverable, disabled: busy || (!canEnableDiscovery && !discoverable) }} accessibilityLabel="Profile discoverable" disabled={busy || (!canEnableDiscovery && !discoverable)} onPress={() => setDiscoverable(v => !v)} style={styles.switchRow}><View style={[styles.switchTrack, discoverable && styles.switchTrackOn]}><View style={[styles.switchThumb, discoverable && styles.switchThumbOn]} /></View><Text style={styles.switchText}>Let signed-in GISMATE members discover my profile</Text></Pressable>
        <Text style={styles.description}>{canEnableDiscovery ? 'Your profile is private by default. Turning discovery on lets every signed-in GISMATE member see your display name, city and bio. Your email is never shown in the directory.' : 'Confirm your email address before appearing in the directory.'}</Text>
        {button(profile ? 'Save profile' : 'Create profile', () => void save())}
      </>}
      {profile ? <UniversityVerification state={verification.state} loading={verification.loading} failed={verification.failed} onChanged={() => void verification.reload()} /> : null}
      <ModerationNotices userId={session.user.id} />
      {isModerator ? <ModerationQueue /> : null}
      {isModerator ? <ActivityReviewQueue /> : null}
      {isAdmin ? <AdminPanel /> : null}
      <AccountDataControls />
      {/* Sign out is a plain row, apart from Save, so it is not pressed by mistake. */}
      <Pressable accessibilityRole="button" accessibilityLabel="Sign out" disabled={busy} onPress={() => void logout()} style={({ pressed }) => [styles.signOut, busy && styles.disabled, pressed && styles.pressed]}><Text style={styles.signOutText}>Sign out</Text></Pressable>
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
