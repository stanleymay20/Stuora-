# GISMATE GA rollout pack (web, iOS, Android)

Prepared 9 Dec 2026 on branch `release/gismate-ga` (draft PR #56). **Status: GA candidate, not released.**
Nothing in this pack has touched production. Every step marked **OWNER** needs Stanley's explicit go at the time it is run.

Authoritative gate list: [GA_RELEASE_GATE.md](./GA_RELEASE_GATE.md). This pack maps each gate to evidence and to the step that closes it.

## 1. What the release contains

| Area | Change | Evidence on the exact branch head |
|---|---|---|
| Consolidation | Stacked PRs #22–#55 + #28 governance docs in one branch; every PR head verified as an ancestor | `git merge-base --is-ancestor` for all 30 open PR heads |
| Open registration | Any confirmed email is a member: Housing, Marketplace, messaging, groups, events, directory, assistant | `tests/database-gismate.test.mjs` (5 suites) |
| Student entitlements | Jobs, Trips, partner student offers, student-only groups/listings need a verified student | same + mutation checks |
| Multi-university verification | Admin-managed institutions/domains (`students`/`mixed`/`staff`), emailed one-time codes, yearly affiliations, one account per address, university requests | DB suites + `supabase/functions/institution-email/core.test.ts` (8) + `tests/web/verification.spec.ts` |
| Consent | Existing listings, groups and directory profiles keep their student-only audience; new content defaults to members; authors choose | `Members use Housing…legacy student content keeps its audience` |
| Rebrand | Visible copy, Auth email templates, web metadata → GISMATE. Bundle IDs `com.stuora.app`, scheme `stuora://`, EAS project and function names unchanged on purpose | 221 browser contracts, branding tests |
| Store builds | New `store-production` EAS profile, production backend only, external feeds/AI/city lookup/group files off | `tests/eas-production-profile.test.mjs` |

Migrations added: `20261209100000_institution_verification`, `20261209110000_open_member_access`, `20261209120000_export_verification_data` (GDPR export covers the new data), each with a verbatim rollback in `supabase/rollback/` (exact-schema round trip tested).

## 2. Gate matrix

| Gate | Status (9 Dec 2026, evening) | Evidence |
|---|---|---|
| Staging migrations 1–6 | **Applied** (institution_verification, open_member_access, export_verification_data, gismate_server_copy, admin_affiliation_lookup, am_i_platform_admin) | 45 functions byte-identical to the repo (body, security definer, search_path); 45 policies, 49 triggers, 153 columns identical to the repo chain |
| Staging rollback rehearsal | **Passed**: all four GA migrations rolled back in one transaction, restored state identical to the pre-migration repo schema (17 functions, 37 policies, 39 triggers), no residue; then re-applied identically | Hashes recorded in the session log |
| Live role matrix (rollback-only) | **62/62 pass**: member, unconfirmed, legacy GISMA student, personal-email verified student, moderator-only, admin-only, suspended, owner, signed-out | `tests/hosted/gismate-role-matrix-staging-rollback.sql`; no residue |
| Owner/admin/moderator | Stanley = platform **owner** (`private.platform_admins`) and **moderator** (`public.moderators`), separate tables, separately revocable; admin and moderator powers proven separate | Role matrix |
| Security advisor (staging) | 0 errors. Warnings: 30 SECURITY DEFINER RPCs callable by signed-in users (by design, each checks identity/role inside); leaked-password protection needs a paid plan | `get_advisors` |
| Edge Functions on staging | institution-email v1 (fails closed until SMTP), group-file-download v5 (L1 fix), listing-photo-intake v16 (2 MB / 2048 px limits) | Deployed from the repo |
| Unit, database and Edge tests | **188/188** Node, **71/71** Deno | Local run 9 Dec |
| Browser tests (3 workers) | **238 passed**, 18 project-specific skips, 0 failed; includes PWA offline, admin panel, axe accessibility (0 serious/critical violations) | Local run 9 Dec |
| Exact-head CI | Re-check on the final head | GitHub Actions |
| PWA + Cloudflare Pages | Built and tested (manifest, icons, service worker, `_headers`, origin binding). Not yet deployed: needs a Cloudflare account and Pages project (free) | `tests/pwa-postexport.test.mjs`, `tests/cloudflare-build.test.mjs`, `tests/web/pwa.spec.ts` |
| Listing photos on staging | Code deployed; activation waits for the stable staging web origin (Cloudflare) | §4 |
| Real email (signup, reset, university code) | **Blocked**: domain purchase + Brevo account (OWNER) | docs/GISMATE_DOMAIN_AND_EMAIL.md |
| Legal texts | Six documents in the app; operator data and lawyer review outstanding (OWNER) | docs/GISMATE_LEGAL_PACK.md |
| Trademark | No GISMATE mark found (TMview incl. EUIPO, DPMA, WIPO). Relevant earlier right: EUTM 008236085 "GISMA BUSINESS SCHOOL" (GUS), classes 35/41 overlap | docs/GISMATE_TRADEMARK_DUE_DILIGENCE.md |
| Store readiness | Existing Play app and App Store Connect record reusable; listing text, privacy answers, screenshots generator ready | docs/store/GISMATE_STORE_PREP.md |
| Physical devices | Not done (OWNER devices) | docs/store/GISMATE_STORE_PREP.md §8 |
| **Production project** | **Paused (INACTIVE)** by the Supabase free tier; untouched. Restoring it is part of the production go | — |
| Backups | Free tier has no PITR: weekly `pg_dump` procedure required before public launch | §10 |

## 3. Code gate (engineering)

1. CI green on the exact head of PR #56 (all four jobs).
2. Independent review of the two migrations by someone who did not write them (RLS is the security boundary).
3. Merge path: `release/gismate-ga` stays the release branch. **Do not merge into `main`** (it is the Vercel production branch) until step 9.

## 4. Staging database (agent can run after step 3; read-back required)

Staging `uptjcspizukpjcoayhtn` has every repo migration through `20261127090000` except `20261124121000_private_listing_media_bucket` (held on purpose).

1. Preflight (read-only): counts of profiles, listings, groups; confirm `public.hook_require_gisma_signup` and the three `a_student_only_read` policies exist.
2. Apply `20261209100000_institution_verification`, `20261209110000_open_member_access`, then `20261209120000_export_verification_data`.
3. Read-back: new tables have RLS enabled; `begin_institution_email_challenge` executable by `service_role` only; eight `a_member_only_read`/`a_student_only_read` policies; existing listings/groups have `audience = 'verified_students'`; GISMA profiles have `student_status = 'verified'`.
4. `get_advisors(security)` → zero findings.
5. Regenerate `src/backend/database.types.ts` from staging and commit.
6. Rollback: run the three `.down.sql` files in reverse order (120000, 110000, 100000).

## 5. Email (OWNER — choose a provider; no paid service without approval)

One SMTP account serves both Supabase Auth and university codes.
- Requirements: a domain you own (e.g. the GISMATE domain once registered), SPF + DKIM + DMARC, **port 465 (implicit TLS)** — Supabase Edge blocks 25 and 587.
- Supabase Auth → SMTP settings: host, 465, user, password, sender `GISMATE <no-reply@your-domain>`.
- Edge secrets for `institution-email`: `GISMATE_SMTP_HOST`, `GISMATE_SMTP_PORT=465`, `GISMATE_SMTP_USER`, `GISMATE_SMTP_PASSWORD`, `GISMATE_MAIL_FROM`, `STUORA_ALLOWED_WEB_ORIGINS`.
- Auth email templates: install the GISMATE versions with `node scripts/stuora-auth-branding.mjs` (staging first).
- Without SMTP the function returns 503 `NOT_CONFIGURED`; the app shows that verification is not available yet. Nothing else breaks.

## 6. People (OWNER)

- Name one **staff moderator** and add them to `public.moderators` on staging, later production.
- Name one **platform admin** (`insert into private.platform_admins(user_id) values (...)` via SQL editor). Admins approve university requests and must choose the domain policy themselves — a university's general domain is usually `mixed` or `staff`, never assumed `students`.
- Seed further universities only after checking their student email domain (registrar or IT pages).

## 7. Staging acceptance (OWNER + testers)

Deploy `institution-email` to staging (`verify_jwt=true`). Switch the Auth *Before User Created* hook on (it now accepts any valid email; rollback: switch it off). Then, on web preview, Android and iPhone:

1. Personal-email account P signs up, confirms, creates a profile, opts into the directory.
2. GISMA account S sees P in the directory; P does **not** see S's older student-only profile until S re-consents.
3. P posts a Marketplace item; S contacts P; both reply; reload; both devices show the thread.
4. P tries to open an older student-only listing by link → refused.
5. P verifies a university address with the emailed code → Jobs/Trips/offers open; P removes the address → closed again.
6. P requests a missing university; admin approves with a policy; P verifies.
7. Event: P publishes, moderator approves, S RSVPs.
8. Recovery: password reset email arrives on each platform and the deep link opens the app.

Record results in a dated checkpoint doc. A failure keeps GA off.

## 8. Builds

| Platform | Profile | Version | Gate |
|---|---|---|---|
| Android (Play internal) | `play-internal` | bump `version` to 0.2.0, `versionCode` 9 | staging acceptance |
| iOS (TestFlight internal) | `testflight` | 0.2.0, `buildNumber` 3 | staging acceptance |
| Production stores | `store-production` | same version after acceptance | **OWNER go** |

The production profile reads its publishable key and the `EXPO_PUBLIC_STUORA_OPERATOR_*` / `EXPO_PUBLIC_STUORA_LEGAL_REVIEWED` values from the EAS **production** environment. A build without completed legal values stops at startup by design.

Store listings must say GISMATE, describe data collected (account email, optional university email, profile, listings, messages, photos), and state the 16+ age rule.

## 9. Production (OWNER go, one sitting, with rollback ready)

Production `mljmifovcthvtuquvyzf` is **paused** and holds only the October foundation migrations; it is ~44 migrations behind the repo.
1. Unpause (free plan: at most two active projects — staging + production; leave `scrolluniversity-beta-staging` paused).
2. Back up (dashboard backup or `pg_dump`) and record it.
3. Apply all repo migrations in file order, except `20261124121000_private_listing_media_bucket` until photos are qualified. Read back after each group; security advisor must be clean.
4. Seed: moderators, platform admin, any approved universities.
5. Auth: SMTP, templates, redirect allow-list (production web origin + `stuora://auth-callback`), hook on.
6. Edge Functions: deploy with production secrets.
7. Web: set the four `EXPO_PUBLIC_*` variables + legal values in Vercel production, then merge `release/gismate-ga` into `main`. Verify the deployed SHA and a real sign-in.
8. Submit store builds for review.

Rollback: Vercel instant rollback to the previous deployment; down migrations in reverse order; Auth hook off; app store builds can be withdrawn before release.

## 10. Operations before announcing GA

- Error monitoring for web and native (a free tier is enough at launch; owner chooses).
- Alert on Edge Function 5xx and Auth email failures.
- Test a restore of the production backup into a scratch project once.
- Support contact and moderator response procedure published.

## Known gaps carried into GA (decide, don't hide)

- **Server copy still says "Stuora"** in moderation notices and some database error messages (6 functions). Needs a small migration with verbatim rollback.
- **App icon and splash** still use the Stuora "S" mark. A GISMATE mark is a design decision.
- **Listing photo uploads stay paused** until the trusted-media cutover and private bucket are qualified.
- **Mixed-domain universities** confirm the address but cannot grant student status until manual review exists (needs GDPR-grade document handling).
- **Jobs/Trips** are verified-student only by this release's decision; opening them to members is a one-line change in `private.reject_non_student_actor` plus tests.
- **External job feeds** stay disabled (Adzuna licence, BA declined).

## 11. Name, domain and trademark (checked 9 Dec 2026)

- Domains: `gismate.com`, `.de`, `.eu`, `.app`, `.io` and `getgismate.com` are all **unregistered** (whois.com registry lookup). Cheapest: `.eu` ≈ US$4.48/yr, `.de` ≈ US$8.88/yr, `.com` ≈ US$14.48/yr. Any registration is spending → needs OWNER approval. A domain is a hard prerequisite for SMTP sender authentication (SPF/DKIM/DMARC) and for store listings' privacy-policy URL.
- No registered or pending "GISMATE" word mark surfaced in public searches (not a substitute for a DPMA/EUIPO/TMview clearance search).
- **Main risk:** "GISMATE" contains "GISMA" in full. Gisma University of Applied Sciences GmbH (HRB 35061 P, Potsdam; part of Global University Systems) is protected by its company name (§ 5, § 15 MarkenG) whether or not a registered mark exists, and a product aimed at its students implies affiliation. Options: (a) written permission/licence from Gisma, (b) launch under a neutral name — the product is now open to every university, which weakens the case for a GISMA-derived name anyway, (c) proceed and accept cease-and-desist risk (not recommended). Decision is OWNER/legal.

## 12. Providers, terms and costs (€0 target)

| Provider | Use | Free-tier limit / terms | Cost risk |
|---|---|---|---|
| Supabase Free | DB, Auth, Storage, Edge | 500 MB DB, 1 GB storage, 500k Edge invocations, 2 projects; **pauses after 7 days inactivity; no backups/PITR**; Edge CPU 2 s | Pausing in quiet weeks; no restore — mitigate with scheduled activity + weekly dump |
| Vercel Hobby | Current web host | **Non-commercial use only** | Move to Cloudflare Pages (free, commercial allowed, unlimited bandwidth) before any monetisation |
| SMTP (choose one) | Auth + university codes | Brevo 300/day (adds "Sent with Brevo" footer); Resend 100/day, 3,000/mo, 1 domain; Gmail SMTP 500/day (app password, not for bulk) | Supabase custom SMTP raises auth limit to 30/h |
| Groq / Cloudflare Workers AI | Bot intent (feature-flagged off in `store-production`) | Free tiers rate-limited; data goes to US (DPF/SCC) | Keep off until DPA reviewed |
| OSM Nominatim / Photon | City lookup (off in `store-production`) | Nominatim: max 1 req/s, attribution, no heavy use | Keep off or self-limit |
| GeoNames | City dataset | CC BY 4.0 — attribution required in app | None |
| Adzuna / Bundesagentur | Jobs feeds | **Disabled** per owner decision | — |
| EAS Free | Builds | ~15 Android + 15 iOS low-priority builds/month | Queue time only |
| Apple Developer Program | iOS distribution | **US$99/yr** | Requires approval |
| Google Play Console | Android distribution | **US$25 one-time** | Requires approval |

Web can ship at €0. iOS and Android public distribution cannot: the store fees above are unavoidable.

## 13. Information only the owner can supply

1. Operator legal name and postal address for service (Impressum; a home address is published unless you use a business address/c-o service).
2. Authorised representative (you, if sole operator) and, if a company exists, register court/number and VAT ID.
3. Contact email and privacy contact email on the chosen domain.
4. Competent supervisory authority (Berlin: Berliner Beauftragte für Datenschutz und Informationsfreiheit).
5. Chosen web host and email provider (`EXPO_PUBLIC_STUORA_WEB_HOST`, `EXPO_PUBLIC_STUORA_EMAIL_PROVIDER`).
6. Confirmation that a lawyer (or a qualified reviewer) has read privacy notice, terms and Impressum → `EXPO_PUBLIC_STUORA_LEGAL_REVIEWED=confirmed`.
7. Decisions/approvals: name (§11), domain purchase, SMTP provider, Apple/Google fees, Cloudflare Pages migration.
8. Physical devices (one iPhone, one Android) and `eas login` for qualification builds.
