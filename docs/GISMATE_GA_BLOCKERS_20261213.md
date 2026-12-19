# GA blockers: SMTP, real multi-user acceptance, native release (2026-12-13)

Compiled from existing evidence only. Nothing was run against staging, Apple, Google or Expo for this record.

## Evidence classes used below

| Class | Meaning | Proves | Does not prove |
|---|---|---|---|
| **M: mocked** | App built for the web, backend replaced by test routes (Playwright, CI) | UI behaviour, wording, accessibility, layout | Database rules, Auth, email, devices |
| **S-DB: staging database** | SQL against `stuora-staging`, usually rolled back | RLS, functions, data rules on the real schema | The app, Auth sessions, email |
| **S-App: live staging app** | The real app on the staging preview with real accounts | End-to-end behaviour through Auth | Physical devices, store builds |
| **D: signed device** | A signed store build installed on a physical device | Native behaviour, deep links, store readiness | — |

## 1. Transactional email (SMTP)

**Source:** `GISMATE_SMTP_QUALIFICATION.md` (13 Dec).

- **Status:** qualified at €0 on paper. Brevo is recommended: 300/day free, no card; Resend and Mailtrap are alternatives. Nothing has been created, configured or sent.
- **Blocker (owner decision):** a sending domain GISMATE controls is needed for SPF, DKIM and DMARC. No GISMATE domain is owned, buying one is outside €0, and using `scrolllibrary.*` needs Stanley's explicit approval. Options: (a) buy a domain; (b) approve a branded subdomain of a domain he owns; (c) stay on the built-in mailer for internal testing only. Option (c) cannot support a beta.
- **Evidence today:** **M** only for the confirmation, recovery and resend UI (EN and now DE). Zero **S-App** with real email.
- **Also open:** the 13 auth email templates are English-only (`lang="en"`); German templates need a decision on choosing the language per recipient.

## 2. Real multi-user acceptance

**Sources:** `GISMATE_PHASE3_RESULTS_p3a1213.md`, `GISMATE_PHASE3_CLEANUP_p3a1213.md`, `GISMATE_ACCEPTANCE_ENVIRONMENT.md`, `RELEASE_CANDIDATE_0.1.7.md`.

- **S-DB:** the 27 Nov contact-privacy scenario passed 27/27 (rolled back); the 13 Dec quota migration was verified.
- **S-App, run p3a1213 (13 Dec):**
  - 10 pass, 0 fail, all for a single account: sign-in, wrong password refused, listings, a group, visibility, the assistant, export.
  - Every multi-account test is **UNTESTED**: isolation, messaging, blocking, groups, B's export, deletion through the app, and sign-in refused after deletion.
  - The QA accounts were removed with the approved UUID-scoped cleanup; residue 0.
- **Blocker:**
  - **Environment:** this sandbox cannot reach the two staging hosts. Option A is two allowlist entries in claude.ai; option B is Stanley's computer.
  - **Accounts:** a new run needs **new QA accounts**, which require owner approval.
  - **Ready:** the runner and the hygiene wrapper (leak scan, permission checks) are ready on PR #64.
- **D:** none.

## 3. Native release (iOS and Android)

> **Correction (14 Dec, from Codex's console checks on 13 Dec):** this section is out of date. TestFlight **0.1.7 (2)** exists with internal installs (so an iOS signed build and an active membership exist: Free Apps Agreement to 22 Nov 2027, auto-renewal unverified, EU trader declaration pending). Play internal testing runs **0.1.7 (8)** since 4 Dec (setup 0/12, 0 closed testers; 12 are needed for 14 days). Both listings are still named Stuora, and neither build contains the 13 Dec review stacks. Current state and checklist: `docs/store/GISMATE_MOBILE_STORE_20261214.md` (release-readiness branch).

**Sources:** `ANDROID_INTERNAL_CHECKPOINT_2026_11_19.md`, `PLAY_INTERNAL_0_1_5.md`, `IOS_TESTFLIGHT_0.1.6_CHECKPOINT_2026-11-22.md`.

- **Android:**
  - Signed AAB 0.1.5 (6), 19 Nov, with the signature verified by OpenSSL. It is on Play **Internal testing** for the owner.
  - Installed-device acceptance and full `bundletool` validation are **pending**.
  - That AAB predates every change since 19 Nov (security fixes, the localisation, the PR stack), so release evidence needs a new build.
  - The Play listing, Data safety and content answers are drafts, not submitted.
  - A verified public deletion URL, privacy URL and support mailbox are required.
- **iOS:**
  - Only an unsigned **Release simulator build** succeeded (CI, 22 Nov).
  - TestFlight needs a paid Apple Developer membership (about €99 a year, outside €0 unless one already exists; unknown here), App Store Connect access and signing credentials in Expo.
  - The manual-only workflow `.eas/workflows/ios-testflight.yml` is prepared and has not been run.
- **Cost and approval:** new EAS builds use Expo build quota; check the free-plan allowance before any build. Store submission and device builds need owner approval.
- **Evidence today:** **D** = Android signature integrity only. No device run of the current code on either platform.

## What engineering can still do at €0 without approval

- Finish the DE/EN screens (215 strings left), translate the client-side file and photo messages, and prepare German auth email templates as files (applying them needs approval).
- Keep the acceptance runner and docs current, so a run can start the day the environment and accounts are approved.
- A native readiness diff since the 0.1.5 build: config, permissions and deep links in `app.json` against the current code (documentation only).
