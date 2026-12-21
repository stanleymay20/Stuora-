# GISMATE: signed test builds, physical-device acceptance and tester onboarding (Round 4)

**Prepared only. No build was started, no tester invited, nothing submitted, nothing paid.** Each ✋ step needs Stanley.
Evidence from this plan is class **D** (physical device, staging backend). It never counts as production evidence. Mocked browser tests (class M) never count as device evidence.

**21 December handover:** keep the existing store identifiers. Use the exact independently reviewed and integrated QA release candidate, not an earlier release branch or unmerged PR; first verify the highest published/uploaded build number in each store and increment the version/build values and their pinned tests together. The standard EAS build hook must validate its exact environment and the same production legal-data requirements used by web builds. The draft legal details must never be treated as approved merely to make a build succeed. Production photos, external feeds, city lookup and AI remain explicitly off until separately qualified. No build or submission without the owner's approval and confirmation of remaining build quota.

## 1. Builds (✋ owner starts them; EAS free tier: check the remaining monthly build quota first, which is €0 if within the quota)

| | iOS | Android |
|---|---|---|
| Profile (`eas.json`) | `testflight` (extends `play-internal`: staging env, remote credentials) | `play-internal` (AAB, staging) or `device-test-android` (APK for sideload) |
| Identity | `com.stuora.app`, App Store Connect app 6838005817 (keep: changing the ID creates a new app) | `com.stuora.app` |
| Version | 0.1.7 is already in TestFlight as build 2 → **bump to 0.1.8 (build 3)** | 0.1.7 (8) is in internal testing → **0.1.8, versionCode 9** |
| Source | the **merged and independently reviewed** QA/release candidate on the deployment-day record; no unreviewed branch or old build | same |
| Command | `eas build -p ios --profile testflight` then `eas submit -p ios --profile testflight` (TestFlight internal only) | `eas build -p android --profile play-internal` then upload to the **internal** track |

Record per build: commit SHA, EAS build ID, artifact hash, feature flags in effect (assistant, city lookup, employers, external feeds, photos, group files).

## 2. Physical-device acceptance (one iPhone and one Android phone; DE **and** EN)

This replaces `DEVICE_TEST_SCRIPT.md` §1.2. That step expects non-GISMA signups to be **refused**, which contradicts the agreed **open registration**: anyone 16+ may register, and verification only adds student privileges.

| Area | Steps | Pass when |
|---|---|---|
| Registration (open) | sign up with a personal address; then a university address | both accounts created; the personal one sees member content and no student-only offers |
| Auth callbacks | confirmation and password-reset links opened **on the phone** (Mail app and Gmail app) | the app opens (`stuora://` scheme, PKCE code exchange); the reset link works once; reopening it shows "expired or used" in the app language |
| Deep links | link opened with the app killed, backgrounded and not installed | killed/backgrounded: correct screen; not installed: web fallback; foreign or malformed links are ignored |
| University verification | send code → enter code → student badge; wrong code ×5 | status shown; lockout message translated |
| Permissions | add a listing photo (if photos are enabled in the build); deny, then allow in Settings | deny → explained, no crash; allow → picker shows only chosen photos (the iOS limited-library prompt uses GISMATE's text) |
| Push notifications | **N/A**: the app has no push library (`expo-notifications` absent). Record "not supported", not "passed" | — |
| Accessibility | VoiceOver (iOS) / TalkBack (Android) through tabs, listing detail, the bot, account deletion; largest system font; 320-pt equivalent width | every control is named and reachable; text at 200% is not clipped; German compound words wrap |
| Language | switch DE↔EN; kill and reopen | choice persists; server errors, assistant answers and moderation notices are in the chosen language; user content is unchanged |
| Network interruption | airplane mode while: loading listings, sending a message, posting, deleting the account | clear offline message; no duplicate post or message after reconnect; deletion shows "uncertain, retry" and never "deleted" unless confirmed |
| Session recovery | background the app for 1 h+ (token expiry); then reopen | silent refresh or a clean sign-in prompt; no data from another account |
| Account deletion (**synthetic accounts only**) | wrong password → correct password | `reason: wrong` message in the app language → deleted, signed out, sign-in refused |
| Files privacy (iOS) | after saving any file, open the Files app → "On My iPhone" → GISMATE | `enableFileSharing: true` exposes the app's Documents folder; **no private group file may land there unencrypted**. Review before group files are enabled |

## 3. TestFlight testing (internal testers; ✋ owner adds them)

1. App Store Connect → GISMATE (still named Stuora) → TestFlight → Internal Testing → add testers (team members only, up to 100; no Apple review needed).
2. Testers install **TestFlight** from the App Store, accept the email invite, and install build 0.1.8 (3).
3. "What to test" text (DE/EN): "Sign up, verify your university email, try Housing, Marketplace, Jobs and Events, switch language, and delete a test account. Use test data only."
4. Feedback: TestFlight screenshot feedback; crashes appear in App Store Connect → TestFlight → Crashes.
5. External TestFlight needs Beta App Review, the privacy URL and a demo account. A demo account is a new account, so it needs ✋.

## 4. Google Play testers (✋ owner recruits; this is outreach)

For personal developer accounts subject to Google's newer-account testing rule (check the actual GISMATE Play Console dashboard), production access requires at least **12 testers opted in for 14 consecutive days** on a **closed** track. Do not equate trader verification or internal testing with production eligibility. [Google Play testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465).

Instructions to send each tester (DE/EN versions to be finalised by the owner):
1. Give your Google account email to the organiser (it is added to the closed-test list; nothing else is collected).
2. Open the opt-in link from the organiser on your Android phone and tap **Become a tester**.
3. Install GISMATE from the Play Store link on the same page (it shows as a test version).
4. **Keep it installed and stay opted in for at least 14 days.** Open it a few times; leaving early resets the count for the developer.
5. Report problems through Play Store → GISMATE → "Send feedback to developer", or to the organiser.
6. Use test data. Do not upload personal documents.

Owner checklist: create the closed track, add the email list, copy the opt-in URL, keep a dated log of who joined (count ≥ 12 for 14 consecutive days), then apply for production access.

## 5. What remains unproven until this runs

No device evidence exists for the current code: TestFlight 0.1.7 (2) and Play 0.1.7 (8) both predate the 13–14 Dec work. Native GA is **NO-GO** until §2 passes on both platforms.

## 6. Store compliance checks before any public submission

- Verify in-app deletion on both signed builds, and a discoverable working external deletion resource on the qualified public web domain for Play Console's Data safety form. Candidate: the authenticated profile route linked from the public privacy page; verify it actually lets a user request deletion from a browser without installing the app. Do not submit a staging URL or a promise to implement deletion later. [Google Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111); [Apple account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion).
- Confirm App Store Connect and Play Console account status, signing identity, current target-platform policies, privacy/data-safety declarations and final legal/support URLs. Record only non-sensitive status, artifact identifiers and evidence. Do not share account credentials or include real QA user data in screenshots.
- Recheck actual highest build numbers in both consoles before any dispatch. The 0.1.8/3/9 values above are a proposal based on the earlier store records, not a guarantee of availability. TestFlight/internal artifacts must target staging; no public production activation or external testing invitation is authorized here.
