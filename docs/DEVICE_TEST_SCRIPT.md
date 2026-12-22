# Device test script (one Android phone + one iPhone, about 15 minutes each)

> **Superseded for current builds (14 Dec 2026):** use `store/GISMATE_DEVICE_ACCEPTANCE_R4.md`. Step 1.2 below (non-GISMA signup refused) contradicts the agreed open registration.

Purpose: collect physical-device evidence for the 0.1.7 controlled beta and the physical-device gate in [GA_RELEASE_GATE.md](GA_RELEASE_GATE.md). The full GA gate is unchanged: a beta pass with photos disabled is not GA acceptance.
Emulated phones in CI (Pixel 7 web, 198 browser tests on 26 Nov 2026) catch layout
and flow bugs; they do not prove native sign-in, deep links, camera/photo access or
push behaviour. Only this script does.

**Before you start**

- Builds (approved 26 Nov 2026): run `eas workflow:run .eas/workflows/device-test.yml`
  from a computer signed in to the `stuora` Expo account, on the commit under test.
  Android: install the APK from the EAS link or QR code (uninstall any
  Play-installed Stuora first). iOS: install from TestFlight once Apple has
  processed the upload. Both point at **staging**.
- Two GISMA test accounts: A on the phone, B on a laptop browser.
- Note per phone: model, OS version, app version/build number, exact source commit, staging deployment/environment, test date and tester initials. The existing TestFlight 0.1.6 build is not evidence for 0.1.7.
- Confirm listing photos, group files and external jobs remain disabled per [RELEASE_CANDIDATE_0.1.7.md](RELEASE_CANDIDATE_0.1.7.md). Record the actual feature flags before testing; stop on unexpected enablement.

Mark each step ✅ / ❌ and write one line for every ❌ (what you saw, a screenshot).

## 1. Account (4 min)

| # | Do | Expect |
| --- | --- | --- |
| 1.1 | Fresh install → sign up with a new `@gisma-student.com` address | Confirmation email arrives; tapping it opens the **app**, signed in |
| 1.2 | Sign up with a non-GISMA address | Refused by the signup hook. If registration succeeds, record FAIL for hook activation; separately verify that student data is inaccessible. Do not waive this GA gate. |
| 1.3 | Force-quit the app, reopen | Still signed in |
| 1.4 | Sign out → "Forgot password" → open the email on the phone | App opens on a set-new-password screen; new password works once; the link doesn't work twice |

## 2. City and feeds (4 min)

| # | Do | Expect |
| --- | --- | --- |
| 2.1 | City chip → type "Munich" → Check | München (Bavaria) first; footer "City data © GeoNames (CC BY 4.0)" opens geonames.org |
| 2.2 | Pick München | Header shows München; still München after force-quit and reopen |
| 2.3 | Events | Events in Munich (Ticketmaster may name it "Munich"); venue line not blank; tapping one opens Ticketmaster |
| 2.4 | City "Frankfurt" → Check | Frankfurt am Main and Frankfurt (Oder) both listed, Main first |
| 2.5 | City "Wien" → Events | Austrian events or "No external events", never German ones |
| 2.6 | Jobs | "External jobs aren't enabled yet" (correct while unlicensed) |
| 2.7 | Airplane mode → Events → Retry, then back online → Retry | Clear error offline; listings back online; no crash |

## 3. Listings and messaging (5 min)

| # | Do | Expect |
| --- | --- | --- |
| 3.1 | Phone (A): create a synthetic Housing listing without a photo | Listing persists; photo upload is visibly unavailable or paused. Unexpected upload availability is a failure of the beta configuration. |
| 3.2 | Check listing photo and camera controls | No active upload or camera path. Record photo acceptance as NOT TESTED (disabled), not PASS. |
| 3.3 | Laptop (B): find A's listing, send a message | Listing visible without photo; conversation stays listing-bound |
| 3.4 | Phone (A): open the message, reply | Arrives on the laptop; survives app restart |
| 3.5 | Phone (A): Report on B's message | "Report sent" confirmation; reporting again says it was already reported |

## 3b. Native layout fixes from PR #54 (4 min)

These cover the 6 Dec 2026 UI/UX audit fixes that browser tests cannot reach.
Run them on a build of the PR #54 head (or the commit that merges it).

| # | Do | Expect |
| --- | --- | --- |
| 3b.1 | iPhone: Messages → open a conversation → tap the message box and type | The box and Send stay above the keyboard; earlier messages scroll |
| 3b.2 | iPhone: Create → Marketplace → tap the price field, then the last field | Each field stays visible while typing; Publish is reachable after closing the keyboard |
| 3b.3 | Both: Stuora Bot → tap the question box | The box and Ask stay above the keyboard |
| 3b.4 | Android: Home → Explore → Housing → open a listing → press Back three times | Listing → Housing list → Home → app closes; never closes from a listing |
| 3b.5 | Android: Messages → open a conversation → press Back | Returns to the conversation list, not out of the app |
| 3b.6 | Phone: Messages with two or more conversations | The list fills the screen; a conversation opens full screen with a back arrow |
| 3b.7 | iPhone with Face ID: look at the tab bar | No extra gap between the tab labels and the home indicator |
| 3b.8 | Housing list | Prices read e.g. "590 € / month" (German phone) and a free item says "Free"; no "active" or "shared_room" |
| 3b.9 | Force-quit and reopen three times, then wait 1 hour and reopen | Still signed in each time (PR #54 removed the custom session lock) |

## 4. Assistant and basics (2 min)

| # | Do | Expect |
| --- | --- | --- |
| 4.1 | Assistant: "student jobs in Berlin" | Honest answer, no invented listings |
| 4.2 | Rotate the phone; set system text size to largest | Nothing cut off or overlapping; buttons still reachable |
| 4.3 | Turn on VoiceOver (iOS) / TalkBack (Android), move through the city picker | Every control is read with a sensible name |
| 4.4 | Profile → Delete account (throwaway account only; needs the confirmation phrase and password) | Account gone; signing in again fails |

## 5. Cleanup and full GA photo acceptance

- Archive/delete the tagged test listing and verify it is no longer discoverable by B. Record test evidence and cleanup outcome without credentials, private messages or personal data in GitHub.
- Before full GA, separately enable the reviewed private media implementation on approved staging only, then test gallery permission, real upload, cross-client signed-image retrieval, outsider denial, session switching, removal/archival and orphan cleanup. Camera must remain unavailable unless separately approved. Repeat on both native platforms. A beta pass cannot satisfy this deferred photo gate.
- Non-GISMA testers may exercise public surfaces and access denial only. Do not grant student access or moderator privileges to make a test pass.

## Result

| Phone | Model / OS | Build | Pass? | Blocking ❌ |
| --- | --- | --- | --- | --- |
| Android | | | | |
| iPhone | | | | |

Both rows must pass for the controlled beta on the exact candidate; any failed or unexecuted mandatory beta step remains open. Any exception requires the owner’s written decision and cannot waive security or privacy gates. Full GA additionally requires the deferred media acceptance and every requirement in GA_RELEASE_GATE.md. No production promotion is authorized by this checklist.
