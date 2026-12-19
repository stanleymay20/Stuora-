# GISMATE App Store and Google Play preparation (9 Dec 2026)

Nothing submitted, nothing paid. Text below is ready to paste once the domain and legal pages are live.

## 1. Accounts (reuse, no new registration)

> **Superseded in part (14 Dec):** the current store state (TestFlight 0.1.7 (2), Play internal 0.1.7 (8), both listings still named Stuora, Apple EU trader declaration pending, Play 0/12 setup and 0 closed testers) is in `GISMATE_MOBILE_STORE_20261214.md`, which also has the checklist and updated DE/EN listing drafts. The table below is the 9 Dec state.

| Store | Existing record | What to confirm |
|---|---|---|
| Google Play | App `4972345199985000037`, package `com.stuora.app`, release 0.1.5 (6) on Internal testing since 19 Nov 2026 | The $25 registration is already paid. Developer account in good standing; developer name and contact email can be changed to GISMATE in Play Console settings. Personal developer accounts created after Nov 2023 must run a closed test with at least 12 testers for 14 days before production access: check the Dashboard |
| Apple | App Store Connect app `6838005817`, bundle `com.stuora.app`, TestFlight profile in `eas.json` | Apple Developer Program membership still active (renews at US$99/yr: renewal is spending, needs your approval). The App Store name is set in App Store Connect, not by the bundle ID |
| Expo (EAS) | Organisation `stuora`, project `1ab07441-…`, remote Android keystore and iOS credentials | Free plan build quota; run builds from the release branch only |

Keep the identifiers `com.stuora.app`: changing them would create new store listings and lose the existing records. Users never see them except in the Play Store URL.

## 2. Listing text

- **App name:** GISMATE
- **Subtitle (iOS, 30):** Housing, jobs and community
- **Short description (Play, 80):** Rooms, marketplace, jobs, trips and events for students and newcomers.
- **Promotional text (iOS, 170):** Find a room, sell what you no longer need, join trips and events, and meet people in your new city. Open to everyone; verified students unlock student-only offers.
- **Description (both, ~1,400 chars):**

  GISMATE helps students and newcomers settle into a new city.

  • Housing: post and find rooms, WG places and sublets.
  • Marketplace: buy and sell furniture, books and everyday items, or give them away.
  • Jobs, trips and events: discover opportunities and activities, reviewed by GISMATE moderators before they go live.
  • Messages: talk to sellers, landlords and organisers without sharing your phone number.
  • Groups and directory: join study circles and communities, and choose whether others can find your profile.
  • Assistant: ask GISMATE where to find what you need.

  Anyone aged 16 or older can join with a personal or university email address. Verifying a university email is optional and unlocks offers and spaces reserved for verified students.

  Safety first: report or block anyone in one tap, every moderation decision comes with a reason, and GISMATE never asks for deposits or ID documents in messages.

  GISMATE is an independent platform. It is not operated, endorsed or sponsored by any university.

- **Keywords (iOS, 100):** students,housing,room,WG,marketplace,jobs,events,trips,newcomers,Berlin,community,flatshare
- **Category:** Lifestyle (primary), Social Networking (secondary, iOS)
- **Support URL:** `https://gismate.com/?stuora=imprint` · **Privacy policy URL:** `https://gismate.com/?stuora=privacy` (both after the domain is live)
- **Account deletion URL (Play requirement):** `https://gismate.com/?stuora=privacy` (section "Downloading and deleting your data"; deletion itself: sign in on the web, Profile → Delete account)

## 3. Apple App Privacy answers ("nutrition label")

Tracking: **No** (no data linked to third-party advertising, no IDFA). Data collected, all **linked to the user**, none used for tracking:

| Apple category | Data | Purpose |
|---|---|---|
| Contact info → Email address | Sign-in email, optional university email | App functionality |
| Contact info → Name | Display name | App functionality |
| User content → Photos | Listing photos (when enabled) | App functionality |
| User content → Other user content | Listings, profile bio, city, group posts | App functionality |
| User content → Messages (other) | In-app messages | App functionality |
| Identifiers → User ID | Account ID | App functionality |

Not collected: location from the device, contacts, health, financial info, browsing history, diagnostics or crash data, purchases. If the assistant (Groq/Cloudflare) is enabled in a store build, add "Other user content" shared with a processor for app functionality; the `store-production` profile keeps it off.

## 4. Google Play Data safety answers

- Data collected: Personal info (email address, name, user IDs), Messages (other in-app messages), Photos, App activity (other user-generated content). Shared with third parties: **No** (processors acting on GISMATE's behalf do not count as sharing).
- Purposes: App functionality, Account management, Fraud prevention, security and compliance (reports, suspensions).
- Encrypted in transit: Yes. Users can request deletion: Yes (in app and via the web app). Data collection optional: university email, profile bio, photos.
- Ads: No. Target audience: 16 and over; not designed for children.

## 5. Age rating

The app has user-generated content and unrestricted messaging between users, with no age verification beyond the 16+ confirmation. Answer the questionnaires truthfully on those points: expect **16+ on iOS** and **USK 16 / PEGI 16 / Teen** on Play (IARC). Do not choose a lower rating.

## 6. Screenshots

Generated from the web build at phone sizes with sample content, by `npm run store:screenshots` (writes to `store-screenshots/`, not committed): iPhone 6.9" (1320 × 2868) and Android phone (1080 × 2340). Sample content is labelled as illustrative in the generator and contains no real people's data. Replace with physical-device captures after device testing if they differ.

## 7. Native build checklist (no expenditure)

1. `eas.json` `store-production` profile: production backend, AI, external feeds, city lookup and group files off.
2. Set `version` to `1.0.0` in `app.json` at release; EAS remote version source increments build numbers.
3. Operator and legal variables (docs/GISMATE_LEGAL_PACK.md) in the Expo `production` environment; production refuses to build without them.
4. Auth redirect URL `stuora://auth-callback` in the production Supabase project.
5. Build: `eas build --profile store-production --platform all` (free plan quota). Submit to TestFlight and Play Internal testing first, never straight to public.

## 8. Physical-device test instructions

Use `docs/DEVICE_TEST_SCRIPT.md`, plus these GA-specific checks on one iPhone and one Android phone:

1. Install from TestFlight / Play Internal testing; open, close, reopen.
2. Sign up with a personal email (not a university one); confirm via the email link on the same phone; the app opens signed in.
3. Browse Housing, Marketplace, Jobs, Trips, Events; save one item; message a second test account.
4. Verify a university address from Profile; enter the code; student-only content appears. Remove the address; it disappears.
5. Post a listing with a photo taken from the gallery; check it appears for the second account and has no location data (download it and inspect EXIF).
6. Report the second account's listing; as moderator, act on it; check both accounts receive their notices.
7. Download my data; Delete account; check sign-in fails afterwards.
8. Airplane mode: the app shows a clear offline state, no crash.
9. Dynamic Type / font scaling at 200 %, VoiceOver / TalkBack through sign-up and one listing.
