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

| Gate | Status | Closes in step |
|---|---|---|
| Exact-head CI (install, Expo check, RLS, typecheck, web export, browser, native export) | Run on PR #56 head; re-check the final head | 3 |
| Postgres authorization tests without weakening RLS | Pass locally (31) | 3 |
| Supabase security advisor clean | Unverified for the new migrations | 4 |
| Real signup confirmation email + callback | **Not done** — needs custom SMTP | 5, 7 |
| Password reset email + single password change | **Not done** — needs custom SMTP | 5, 7 |
| Two-account create/discover/message with real image | **Not done** — photo uploads still paused | 7 |
| Auth redirect allow-list (prod web origin + `stuora://auth-callback`) | **Not done** | 9 |
| Physical iPhone + Android qualification | **Not done** — no 0.2 builds yet | 8 |
| Block/report/moderation enforceable | Implemented; no named moderator yet | 6 |
| Error monitoring + rollback proven | Rollback scripts exist; monitoring not wired | 10 |
| Backup/restore procedure tested | **Not done** | 10 |
| Privacy, terms, Impressum, marketplace safety approved | **Not done** — production build refuses to start without them | 9 |
| Trademark "GISMATE" (DPMA/EUIPO) + permission re: GISMA marks | **Not done** | OWNER |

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
