# GISMATE mobile: corrected store evidence, store checklist and DE/EN listing drafts (14 Dec 2026)

**Drafts only. Nothing here was entered in App Store Connect or Play Console.** No store change, submission, build, purchase or account action was made.

## 1. Corrected evidence (Codex console checks, 13 Dec 2026)

This **replaces** older statements that "only an unsigned iOS simulator build exists", that Apple membership is "unknown", and that the Play release is "0.1.5 (6)".

| | Apple (App Store Connect / TestFlight) | Google Play |
|---|---|---|
| Store name today | **Stuora** (not yet GISMATE) | **Stuora** (not yet GISMATE) |
| Latest build | TestFlight **0.1.7 (2)**, internal testers have installed it | Internal testing **0.1.7 (8)**, active since **4 Dec 2026** |
| Account / agreements | Free Apps Agreement **active until 22 Nov 2027**; membership **auto-renewal unverified** | Personal developer account; store **setup tasks 0/12** done |
| Pending | **EU trader declaration (DSA) pending** | Closed test: **0 testers**; production access needs **12 opted-in testers for 14 consecutive days** |
| Proves current code? | **No.** 0.1.7 (2) predates the 13 Dec review stacks | **No.** 0.1.7 (8) predates the 13 Dec review stacks |

Evidence class: console observation by Codex (not D). No device run of the current code exists on either platform. Release evidence needs new builds from the merged release branch, after owner approval.

## 2. Store checklist (owner actions marked ✋, none done here)

**Both stores**
- [ ] ✋ Rename the listing from Stuora to **GISMATE**. Keep `com.stuora.app` (a new ID would create a new app and lose the records).
- [ ] Merge the approved stacks, then build 0.1.8 from the release branch (free EAS quota: check the remaining allowance first) ✋.
- [ ] Device acceptance on a physical iPhone and Android phone with the new builds (`docs/DEVICE_TEST_SCRIPT.md`), recorded as class D.
- [ ] Live URLs on the approved domain: privacy, support (imprint), account deletion. The Play deletion URL must work without the app.
- [ ] Screenshots in German and English from `npm run store:screenshots`, after the stacks are merged.
- [ ] Privacy answers (Apple App Privacy, Play Data safety): `GISMATE_STORE_PREP.md` §3–4; re-check them against the final feature flags (AI assistant, external feeds, journey planner).
- [ ] Age rating 16+ questionnaire (§5 there).
- [ ] Legal pages approved by a lawyer (German draft: `docs/legal/GISMATE_LEGAL_DE_DRAFT.md` on the i18n branch).

**Apple**
- [ ] ✋ Verify membership auto-renewal (renewal is a spending decision).
- [ ] ✋ Complete the **EU trader declaration**. As a trader, the address, phone and email are shown publicly on the EU store page; this is a personal-data decision.
- [ ] TestFlight internal test of the new build, then external TestFlight review (needs the privacy URL).
- [ ] App Store review notes: a demo account is required for review. That is a new account, so it needs owner approval ✋.

**Google Play**
- [ ] Finish the 12 setup tasks (content rating, target audience, data safety, ads = none, app access with demo credentials ✋, news app = no, government app = no, financial features = none, health = none, privacy URL, deletion URL, store listing).
- [ ] ✋ Recruit **12 voluntary testers** for a closed test and keep them opted in for **14 consecutive days**. Recruiting is outreach, so it needs the owner.
- [ ] Production access application after day 14.

## 3. Listing drafts (DE and EN)

The structure follows the app's three sections, **Uni · Life · Career & Business**. Counts in brackets are measured by script (Unicode characters): EN description 1,247 and DE 1,458 of 4,000.

### English

- **Name (30):** GISMATE
- **Subtitle, iOS (30):** Uni, life & career in one app *(29)*
- **Short description, Play (80):** Rooms, marketplace, jobs, trips and events for students and newcomers. *(70)*
- **Promotional text, iOS (170):** Find a room, sell what you no longer need, discover jobs, trips and events, and meet people in your new city. Verified students unlock student-only offers. *(155)*
- **Keywords, iOS (100):** students,housing,room,WG,flatshare,marketplace,jobs,events,trips,newcomers,Berlin,Potsdam,community *(99)*
- **Description:**

  GISMATE helps students and newcomers settle into a new city, organised in three sections.

  UNI
  • Groups for study circles and courses, and a member directory you choose to join.
  • Optional university email verification unlocks student-only offers and spaces.
  • Student savings and funding: scholarships and grants with links to the official programme pages.

  LIFE
  • Housing: post and find rooms, WG places and sublets.
  • Marketplace: buy, sell or give away furniture, books and everyday items.
  • Trips and events, reviewed by GISMATE moderators before they go live.
  • An arrival checklist for your first 30 days: campus trip, semester ticket and registering your address.

  CAREER & BUSINESS
  • Jobs posted by students and verified employers, reviewed before publication.

  Messages let you talk to sellers, landlords and organisers without sharing your phone number.

  Anyone aged 16 or older can join with a personal or university email address. GISMATE is available in German and English.

  Safety first: report or block anyone in one tap, every moderation decision comes with a reason, and GISMATE never asks for deposits or ID documents in messages.

  GISMATE is an independent platform. It is not operated, endorsed or sponsored by any university.

### Deutsch

- **Name (30):** GISMATE
- **Untertitel, iOS (30):** Uni, Leben und Karriere *(23)*
- **Kurzbeschreibung, Play (80):** Zimmer, Marktplatz, Jobs, Ausflüge und Events für Studierende und Neue. *(71)*
- **Werbetext, iOS (170):** Finde ein Zimmer, verkauf, was du nicht mehr brauchst, entdecke Jobs, Ausflüge und Events und lerne Leute in deiner neuen Stadt kennen. *(135)*
- **Keywords, iOS (100):** Studium,Studierende,WG,Zimmer,Wohnung,Marktplatz,Jobs,Events,Ausflüge,Berlin,Potsdam,Community *(94)*
- **Beschreibung:**

  GISMATE hilft Studierenden und Neuankömmlingen, in einer neuen Stadt anzukommen, aufgeteilt in drei Bereiche.

  UNI
  • Gruppen für Lerngruppen und Kurse und ein Mitgliederverzeichnis, dem du freiwillig beitrittst.
  • Die optionale Verifizierung deiner Hochschul-E-Mail schaltet Angebote und Bereiche nur für Studierende frei.
  • Studi-Rabatte und Förderung: Stipendien und Förderprogramme mit Links zu den offiziellen Programmseiten.

  LEBEN
  • Wohnen: Zimmer, WG-Plätze und Zwischenmieten anbieten und finden.
  • Marktplatz: Möbel, Bücher und Alltagsdinge kaufen, verkaufen oder verschenken.
  • Ausflüge und Veranstaltungen, vor der Veröffentlichung von der GISMATE-Moderation geprüft.
  • Eine Checkliste für deine ersten 30 Tage: Weg zum Campus, Semesterticket und Anmeldung deines Wohnsitzes.

  KARRIERE & BUSINESS
  • Jobs von Studierenden und verifizierten Arbeitgebern, vor der Veröffentlichung geprüft.

  Über Nachrichten sprichst du mit Verkäufer*innen, Vermieter*innen und Veranstaltenden, ohne deine Telefonnummer zu teilen.

  Alle ab 16 Jahren können mit einer privaten oder Hochschul-E-Mail-Adresse mitmachen. GISMATE gibt es auf Deutsch und Englisch.

  Sicherheit zuerst: Du kannst andere mit einem Tipp melden oder blockieren, jede Moderationsentscheidung wird begründet, und GISMATE fragt in Nachrichten nie nach Kautionen oder Ausweisdokumenten.

  GISMATE ist eine unabhängige Plattform. Sie wird von keiner Hochschule betrieben, unterstützt oder gesponsert.

**Claims to keep true:** the assistant is not mentioned, because it is feature-gated. Jobs from external providers are not mentioned, because external feeds are off by default. "Verified employers" assumes the employer feature ships; remove that phrase if it does not. Do not name any university in the listing.
