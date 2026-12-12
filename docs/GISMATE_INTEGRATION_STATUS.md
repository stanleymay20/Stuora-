# GISMATE integrations and member journeys — status

Updated 12 Dec 2026. See [release evidence](GISMATE_RELEASE_EVIDENCE_20261212.md). Branch `release/gismate-ga`.
Status words: **verified on staging**, **verified in production**, **blocked** (named
external dependency), **unverified** (not yet exercised). Production is not live, so
nothing is verified in production.

How staging was exercised: a disposable QA member (`qa-vbb-…@example.invalid`,
display name "QA VBB probe (staging, delete after)") signed in through the real
Auth API, and the database's own HTTP client (`pg_net`) called the deployed Edge
Functions with that session. This is the same path the app uses, minus the
browser. The browser layer is covered by Playwright with mocked responses; a signed-in browser check on 12 Dec covered Events and the VBB test system.

## Provider inventory

| Feature (screen) | Backend | Upstream | Credential (name only) | Permitted use | Status | Evidence |
|---|---|---|---|---|---|---|
| Events: external listings (Life → Events) | `external-data` action `feed` | Ticketmaster Discovery v2 | `TICKETMASTER_API_KEY` (set) | Default key: 5,000 calls/day; link-out with attribution | **Verified on staging** | v28, 11 Dec 21:11 UTC, QA member, Berlin: 16 events, source status ok; earlier owner session at d5dc0bd: Berlin 16, Hamburg 12 (counts change) |
| City lookup ("Check city") | `external-data` action `city` | GeoNames in our database; Photon / Nominatim fallback | `STUORA_NOMINATIM_CONTACT` (optional) | GeoNames CC BY 4.0; OSM usage policy | **Verified on staging** | 21:11 UTC, "Potsdam": 2 GeoNames results with attribution |
| Campus journey | `external-data` journey | VBB test | `VBB_ACCESS_ID` stored | Test only | **Verified on staging** | Three origins returned journeys. Production requested, awaiting approval |
| Jobs: external listings | `external-data` action `feed` | Adzuna | `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `ADZUNA_COMMERCIAL_LICENSE=confirmed` | Showing jobs to signed-in users needs Adzuna's commercial licence (paid) | **Blocked**: commercial licence | Status call: no job sources enabled |
| Jobs: external listings | same | Bundesagentur für Arbeit Jobsuche | `BA_JOBSUCHE_ENABLED=true` | BA declined a partnership for this use on 26 Nov | **Blocked**: written BA approval | Off |
| AI assistant | `stuora-assistant` | Groq (then Cloudflare, then rules) | provider keys set on staging (names in the function) | Store builds keep it off until the provider DPA is reviewed | **Verified on staging** (server) | 11 Dec, QA member, "cheap room in Berlin under 600 euros": source Groq, intent housing/Berlin/€600, 0 results, no invented items |
| Email: sign-up confirmation, password recovery | Supabase Auth | none configured | SMTP settings in the Auth dashboard | — | **Blocked**: approved sender, SMTP and delivery tests | Auth settings endpoint: email sign-up on, confirmation required, email the only provider |
| Email: university codes | `institution-email` | none configured | `GISMATE_SMTP_HOST/USER/PASSWORD`, `GISMATE_MAIL_FROM` | — | **Blocked**: same as above | Provider delivery remains unverified |
| Housing, Marketplace (member-posted) | database RPCs | none (member content) | — | — | **Unverified in the deployed UI**; database rules verified | Role matrix 75/75 (9 Dec); staging has 0 listings |
| Member jobs, trips, events (member-posted) | database RPCs + moderator review | none | — | — | **Unverified in the deployed UI**; database rules verified | Role matrix: post, review, apply, join |
| Messaging | database | none | — | — | **Unverified in the deployed UI** | Staging has 0 messages |
| Partner student offers | `student_benefits` | partners (none signed) | — | — | **Blocked**: no partner agreements; nothing seeded | — |
| Listing photos | `listing-photo-intake` + private bucket | none | `STUORA_TRUSTED_MEDIA_ACTIVATION`, `STUORA_ALLOWED_WEB_ORIGIN` (not set) | — | Storage privacy **verified on staging**; uploads **unverified** (off) | Private-bucket migration applied 11 Dec; isolation check 5/5 |
| Group files | `group-file-*` | ClamAV scanner (self-hosted) | worker tokens | — | **Off**: cleanup worker not scheduled, so deleted accounts' files would remain | Audit A-04 |

## Member lifecycle

| Step | Status |
|---|---|
| Sign-up and confirmation email | **Blocked** (email) |
| Sign-in (existing member) | **Verified on staging** (owner session at d5dc0bd; QA member through the Auth API on 11 Dec) |
| Password recovery | **Blocked** (email) |
| University verification, 8-digit code, expiry | **Blocked** (email); code rules verified in tests and the live role matrix |
| Account deletion | **Unverified live**; function logic matches the repository |

See the [current release gates](GISMATE_RELEASE_EVIDENCE_20261212.md) before enabling feeds or onboarding testers.
