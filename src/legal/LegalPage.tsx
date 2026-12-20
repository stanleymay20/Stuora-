import React from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { features, operator } from '../backend/features';
import { useLanguage, type Language } from '../i18n/LanguageProvider';
import { documentsDe, INDEPENDENCE_NOTICE_DE, legalTitlesDe } from './de';

export type LegalDocument = 'privacy' | 'terms' | 'imprint' | 'safety' | 'verification' | 'moderation';
const titlesEn: Record<LegalDocument, string> = {
  privacy: 'Privacy notice', terms: 'Terms of use', imprint: 'Imprint', safety: 'Community guidelines and safety',
  verification: 'University verification policy', moderation: 'Moderation and reporting',
};

export const legalTitles = (language: Language) => (language === 'de' ? legalTitlesDe : titlesEn);

export type Section = { heading: string; body: string[] };

function privacy(): Section[] {
  const optional: string[] = [];
  if (features.aiAssistant) optional.push('GISMATE Bot (optional): when you ask the Bot a question, the text of that question — never your name, email or messages — is sent from our server to Groq, Inc. (USA) and, if Groq is unavailable, to Cloudflare, Inc. (USA) to recognise what you are looking for. Results always come from GISMATE itself. Transfers rely on the EU–US Data Privacy Framework or standard contractual clauses.');
  if (features.externalFeeds) optional.push('Jobs and events feeds (optional): the city and search words you choose are sent from our server — not from your device — to the listing providers that are switched on (currently Ticketmaster; Adzuna and the Bundesagentur für Arbeit only if enabled under their terms) to show their public listings. Each listing names its provider. Details open in GISMATE. Saving a result stores its provider ID on this device under your account until removed. Sharing sends the public link through the service you choose. External links open the provider, whose privacy notice applies.');
  if (features.cityLookup) optional.push('City check (optional, for signed-in members): the city name you type is first matched against GeoNames place data held in GISMATE’s own database, so no one else receives it (place data © GeoNames, CC BY 4.0). Only when that finds nothing — for example a city outside Germany — is the name sent from our server to OpenStreetMap Nominatim (OpenStreetMap Foundation, UK) or, if that is unavailable, to Photon (komoot GmbH, Germany), which uses the same OpenStreetMap data. No location, GPS or IP address of yours is shared.');
  if (features.transitPlanner) optional.push('Journey planner (optional, for signed-in members): the start and destination you submit are sent from our server — not from your device — to VBB Verkehrsverbund Berlin-Brandenburg GmbH, Germany, to find public-transport connections. Your name, email and location are not sent. To reduce repeat requests, our server keeps a shared copy of each answer without any link to your account: connections for about a minute and matched stop names for up to a week.');
  if (features.employerReview) optional.push('Employer verification (optional, at your request, Art. 6(1)(b) GDPR): the legal organisation name and work email domain you enter, your account email address, the request status and decision dates. The platform administrator sees these to check your authority to post for the organisation. Vacancies you publish as a verified employer are linked to the request. The request is deleted with your account.');
  return [
    { heading: 'Controller', body: [`${operator.name}, ${operator.address}. Email: ${operator.email}. Privacy contact: ${operator.privacyContact}.`] },
    { heading: 'What we process and why', body: [
      'Account: email address and password hash, to provide your account (Art. 6(1)(b) GDPR).',
      'Profile: display name, city and bio. Your profile only appears in the directory after you switch on discovery and confirm it (Art. 6(1)(a) GDPR). It is then visible to signed-in GISMATE members, or only to verified students if you choose that; you can switch it off at any time.',
      'University verification (optional, at your request, Art. 6(1)(b) GDPR): the university email address you enter, the institution it belongs to, and when it was verified and expires. We email a one-time code to that address; only a salted hash of the code is stored, and verification attempts are deleted after 30 days. A verified address is kept while it is active, at most one year before you renew it, and you can remove it at any time. Your university address is never shown to other members. Only the fact that you are a verified student is used, to unlock student offers and student-only content.',
      'Listings, photos, saved items, messages, groups and group posts you create, to run the service (Art. 6(1)(b) GDPR). Listing photos added through GISMATE’s photo processing are re-encoded on our server and their camera and location metadata is removed before anyone can see them. Photos uploaded before that processing was introduced are stored as uploaded; remove and re-add them to strip their metadata.',
      'Reports, moderation decisions, blocks, rate-limit counters and security logs, to keep members safe and prevent abuse (Art. 6(1)(f) GDPR). Moderators see the reported content, never who reported it, and the person reported is not told who reported them.',
    ] },
    { heading: 'Service providers', body: [
      `Supabase, Inc. hosts our database, sign-in and file storage (servers in Frankfurt, Germany), ${operator.webHost} serves the web app, and ${operator.emailProvider} delivers account and verification emails, each as a processor under Art. 28 GDPR.`,
      ...optional,
    ] },
    { heading: 'How long we keep data', body: [
      'Your data is kept while your account exists. Deleting your account removes your profile, listings, photos, saved items, group memberships, group posts, messages you sent and reports you filed. Reports other students filed about your content, with a copy of the reported text, may be kept for as long as needed to handle abuse. If an account is suspended, a one-way fingerprint of its email address is kept so the same address cannot simply re-register. Short-lived rate-limit counters expire within a day.',
    ] },
    { heading: 'Your rights', body: [
      'You can access and download your data (Profile → Download my data), correct your profile, switch off discovery and delete your account (Profile → Delete account) yourself. You also have the rights to restriction, objection and data portability, and you can withdraw consent at any time without affecting earlier processing.',
      `You may complain to a data-protection supervisory authority, for example ${operator.supervisoryAuthority}.`,
    ] },
    { heading: 'Device storage and cookies', body: [
      'GISMATE sets no advertising or analytics cookies and uses no tracking tools, so no cookie banner is shown. It stores only what is strictly necessary for the service you asked for (§ 25(2) no. 2 TDDDG): your sign-in session, your chosen city and language, your arrival plan, your notes on funding offers, the results you saved from event and job providers and, on the web, an offline copy of the app’s own files so it can open without a connection. None of this is shared with third parties. Deleting your account in the app also removes your entries on that device, but not on other devices you have used; if something cannot be removed, the app tells you.',
    ] },
    { heading: 'Downloading and deleting your data', body: [
      'Profile → Download my data gives you a machine-readable (JSON) copy of your account, profile, listings and photos, saved items, conversations, messages you sent, groups and posts, reports you filed, blocks, notices, university verifications and requests, and the audience you chose for your content (Art. 15 and 20 GDPR). You can download it up to five times a day.',
      'Profile → Delete account deletes your account permanently, without a waiting period. The app confirms the deletion; if it cannot confirm it, it says so and lets you check again. Your profile, listings and photos, saved items, group memberships and posts, messages you sent, university verifications and requests, and reports you filed are deleted with it. What is kept is listed under "How long we keep data". Deleting your account cannot be undone; download your data first if you want a copy.',
    ] },
    { heading: 'No tracking, no advertising', body: ['GISMATE uses no advertising trackers and does not sell personal data.'] },
  ];
}

function terms(): Section[] {
  return [
    { heading: 'About GISMATE', body: [
      INDEPENDENCE_NOTICE + ' University names appear in GISMATE only to describe which email domains can verify student status; this does not mean that a university works with GISMATE.',
    ] },
    { heading: 'Who may use GISMATE', body: [
      'GISMATE is open to everyone aged 16 or older. You must give accurate information and keep your password secret. One person, one account.',
      'Some offers and spaces are for verified students. Only verify a university email address that is yours and that you are entitled to use as a student. Using someone else’s address, or keeping student status you no longer hold, can lead to removal of the status or suspension.',
    ] },
    { heading: 'What you post', body: [
      'Only post genuine offers, jobs, trips and events that you are entitled to make. Do not post prohibited, illegal, discriminatory, misleading or unsafe content, and do not harass other members. Follow the community guidelines.',
      'You keep the rights to your content and allow GISMATE to display it within the service for as long as it is published.',
    ] },
    { heading: 'Deals between students', body: ['GISMATE does not take part in, guarantee or process payments for deals between students. Never pay a deposit before viewing a room or meeting the seller, and never share bank or identity documents in messages.'] },
    { heading: 'Moderation', body: ['We may remove content or suspend accounts that break these terms. You will be told why in your GISMATE notices and can reply to the contact address below if you disagree.'] },
    { heading: 'External listings', body: ['Jobs and events marked with a provider name come from that provider. GISMATE does not check or guarantee them, and the provider’s terms apply once you follow a link.'] },
    { heading: 'Liability', body: ['We are liable without limitation for intent and gross negligence and for injury to life, body or health. For slight negligence we are liable only for breaches of essential obligations and limited to typical, foreseeable damage. Statutory consumer rights are unaffected.'] },
    { heading: 'Contact', body: [`${operator.name}, ${operator.address}, ${operator.email}.`] },
  ];
}

function imprint(): Section[] {
  return [
    { heading: 'Provider (§ 5 DDG)', body: [operator.name, operator.address, `Represented by: ${operator.representative}`] },
    { heading: 'Contact', body: [`Email: ${operator.email}`] },
    { heading: 'Independence', body: [INDEPENDENCE_NOTICE] },
    ...(features.transitPlanner ? [{ heading: 'Timetable data', body: ['Public-transport connections: VBB Verkehrsverbund Berlin-Brandenburg GmbH (vbb.de). Timetable data is provided without guarantee; check your journey with VBB before you travel.'] }] : []),
    ...(operator.register ? [{ heading: 'Register', body: [operator.register] }] : []),
    ...(operator.vatId ? [{ heading: 'VAT ID (§ 27a UStG)', body: [operator.vatId] }] : []),
    { heading: 'Responsible for content (§ 18(2) MStV)', body: [`${operator.representative}, ${operator.address}`] },
  ];
}

function verification(): Section[] {
  return [
    { heading: 'Optional, and separate from your account', body: [
      'Anyone aged 16 or older can use GISMATE with a personal or institutional email address. Verifying a university email address is optional. It unlocks offers, spaces and posts that are limited to verified students. You verify from your profile without creating a second account.',
    ] },
    { heading: 'How it works', body: [
      'You enter your university email address. If the university’s domain is in our list, we email an eight-digit code to that address. Entering the code within 15 minutes proves that you can receive email there. You have five attempts per code, and requests are rate-limited.',
      'A verified address counts for one year. After that, verify again to keep student status. You can remove a verified address at any time.',
      'One university address can be verified by one GISMATE account at a time, and another member’s sign-in address cannot be verified as yours.',
    ] },
    { heading: 'Which addresses count as student addresses', body: [
      'Administrators keep the list of university domains after checking each university’s own information. A domain used only by students verifies student status. A domain shared by staff and students proves only that you own the address; student status there needs a later manual review, which is not offered yet. A staff-only domain never gives student status.',
      'If your university is missing, ask for it to be added from your profile. A request is not a promise to add the university.',
    ] },
    { heading: 'Your responsibilities', body: [
      'Verify only an address that belongs to you and that you are entitled to use as a student. Tell us, or remove the address yourself, when you stop being a student.',
      'Administrators may revoke a verification that was obtained by mistake or misuse; a revoked address cannot be verified again. Misuse can also lead to suspension under the terms.',
    ] },
    { heading: 'Privacy', body: [
      'Your university address is never shown to other members. We keep the address, the institution and the verification dates while the verification is active and as long as your account exists. Codes are never stored, only a salted hash, and verification attempts are deleted after 30 days. Documents such as student ID cards are not requested or accepted.',
    ] },
  ];
}

function moderation(): Section[] {
  return [
    { heading: 'Reporting', body: [
      'Every listing, message, group post and profile has a Report button. You can also report by email to the contact address in the Imprint, naming the content and why you think it is illegal or breaks the community guidelines. You do not have to sign in to report illegal content by email.',
      'The person you report is not told who reported them. Moderators see the report and the reported content, not the reporter’s identity.',
    ] },
    { heading: 'Review', body: [
      'GISMATE moderators review reports by hand, without automated decisions. Jobs, trips and events are reviewed before they are published. Moderators cannot decide reports or review posts they are involved in.',
      'Possible outcomes: no action; removal of the content; suspension of the account. A suspended account cannot post, message or join activities, and the email address cannot be used to register again while the suspension lasts.',
    ] },
    { heading: 'Reasons and appeals', body: [
      'If we act on your content or account, you receive a notice in GISMATE with the reason (Art. 17 DSA). The person who reported receives the outcome. You can dispute a decision by replying to the contact address in the Imprint; a different moderator reviews it where possible, and we tell you the result.',
      'You can also use the courts or, where available, an out-of-court dispute settlement body.',
    ] },
    { heading: 'Contact point for authorities and members', body: [
      `Single point of contact under Art. 11 and 12 DSA: ${operator.email} (English or German).`,
    ] },
  ];
}

function safety(): Section[] {
  return [
    { heading: 'Community guidelines', body: [
      'Be respectful. No harassment, hate, threats, sexual content involving anyone without consent, or content that targets people for who they are.',
      'Be genuine. Post only real offers you are entitled to make, describe items and rooms honestly, and never impersonate a person, landlord, employer or university.',
      'Be safe. No illegal goods or services, weapons, drugs, counterfeit items, or requests for payment outside a safe, traceable method. Jobs must state real pay and must not ask applicants to pay.',
      'Respect privacy. Do not post other people’s personal data, addresses, ID documents or photos without their permission.',
      'Student-only spaces are for verified students. Do not share their content outside them.',
      'Breaking these guidelines can lead to removal of content, loss of student status or suspension. Every decision comes with a reason you can reply to.',
    ] },
    { heading: 'Report anything that feels wrong', body: ['Every listing, message, group post and profile has a Report button. Reports go to GISMATE moderators; the person you report is not told who reported them. In a one-to-one conversation they may still be able to guess, so block them as well if you feel unsafe.'] },
    { heading: 'Block someone', body: ['In a conversation, choose Block to stop that person from contacting you. You can unblock them later from the same conversation.'] },
    { heading: 'Common scams', body: ['Requests to pay a deposit before a viewing, to move to another app straight away, to send ID documents or to pay by gift card are warning signs. Report them.'] },
    { heading: 'Emergencies', body: ['If you or someone else is in immediate danger, call 112.'] },
  ];
}

const documents: Record<Language, Record<LegalDocument, () => Section[]>> = {
  en: { privacy, terms, imprint, safety, verification, moderation },
  de: documentsDe(features, operator),
};
// Shown until every operator detail is real AND the operator has confirmed the legal review.
const DRAFT = {
  en: { details: 'Draft for review: operator details are not complete yet. This build must not be used publicly.', review: 'Draft: this text has not been legally reviewed yet.' },
  de: { details: 'Entwurf zur Prüfung: Die Betreiberangaben sind noch nicht vollständig. Diese Version darf nicht öffentlich genutzt werden.', review: 'Entwurf: Dieser Text ist noch nicht rechtlich geprüft.' },
};

export default function LegalPage({ document, onNavigate }: { document: LegalDocument; onNavigate: (doc: LegalDocument) => void }) {
  const { language } = useLanguage();
  return (
    <View style={styles.card} testID={`legal-${document}`}>
      <Text accessibilityRole="header" style={styles.title}>{legalTitles(language)[document]}</Text>
      {operator.placeholder || !operator.legalReviewed ? (
        <Text accessibilityRole="alert" style={styles.draft}>{[operator.placeholder && DRAFT[language].details, !operator.legalReviewed && DRAFT[language].review].filter(Boolean).join(' ')}</Text>
      ) : null}
      {documents[language][document]().map(section => (
        <View key={section.heading} style={styles.section}>
          <Text accessibilityRole="header" aria-level={2} style={styles.heading}>{section.heading}</Text>
          {section.body.map((paragraph, i) => <Text key={i} style={styles.body}>{paragraph}</Text>)}
        </View>
      ))}
      <LegalLinks current={document} onNavigate={onNavigate} />
    </View>
  );
}

/** Shown wherever the legal links appear: GISMATE is an independent brand. */
export const INDEPENDENCE_NOTICE = 'GISMATE is an independent platform open to everyone. It is not operated, endorsed or sponsored by any university, including Gisma University of Applied Sciences.';

export function LegalLinks({ current, onNavigate }: { current?: LegalDocument; onNavigate: (doc: LegalDocument) => void }) {
  const { language } = useLanguage();
  return (
    <View style={styles.footer}>
    <View style={styles.links} accessibilityRole="none">
      {(Object.keys(titlesEn) as LegalDocument[]).filter(d => d !== current).map(doc => (
        <Pressable key={doc} accessibilityRole="link" onPress={() => onNavigate(doc)} style={styles.link}>
          <Text style={styles.linkText}>{legalTitles(language)[doc]}</Text>
        </Pressable>
      ))}
      {!operator.placeholder ? (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(`mailto:${operator.email}`)} style={styles.link}>
          <Text style={styles.linkText}>{language === 'de' ? 'Kontakt' : 'Contact'}</Text>
        </Pressable>
      ) : null}
    </View>
    <Text style={styles.independence} testID="independence-notice">{language === 'de' ? INDEPENDENCE_NOTICE_DE : INDEPENDENCE_NOTICE}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { gap: 8 },
  independence: { fontSize: 12, lineHeight: 17, color: '#4A5166' },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, borderWidth: 1, borderColor: '#E9EAF1', padding: 20, gap: 14 },
  title: { fontSize: 26, fontWeight: '900', color: '#11162F' },
  draft: { backgroundColor: '#FFF4D6', color: '#6B4A00', padding: 12, borderRadius: 12, fontSize: 13, fontWeight: '700' },
  section: { gap: 6 },
  heading: { fontSize: 16, fontWeight: '900', color: '#11162F' },
  body: { fontSize: 14, lineHeight: 21, color: '#3D4459' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  linkText: { color: '#5635E7', fontWeight: '800', fontSize: 13, textDecorationLine: 'underline' },
});
