# GISMATE rollout pack (web, iOS, Android)

Reconciled 9 Dec 2026 (evening) on branch `release/gismate-ga`, draft PR #56.
**Status: private-beta candidate. Not released. Production unauthorised and untouched.**
Release path: secure private beta → public beta → GA. Steps marked **OWNER** need Stanley's explicit go.

This pack supersedes the earlier STUORA handoff and audit documents in `docs/`
where they disagree (they describe the GISMA-only design, in which Jobs and
Trips were limited to verified students; that is no longer true).

Companion documents:
[security review](GISMATE_SECURITY_REVIEW.md) ·
[production infrastructure](GISMATE_PRODUCTION_INFRASTRUCTURE.md) ·
[legal pack](GISMATE_LEGAL_PACK.md) ·
[domain and email](GISMATE_DOMAIN_AND_EMAIL.md) ·
[trademark due diligence](GISMATE_TRADEMARK_DUE_DILIGENCE.md) ·
[store preparation](store/GISMATE_STORE_PREP.md) ·
[brand](brand/GISMATE_BRAND.md) ·
[revenue and sustainability](GISMATE_REVENUE_AND_SUSTAINABILITY.md)

## 1. Product rules as implemented

| Who | Gets | Enforced by |
|---|---|---|
| Visitor (signed out) | Legal pages only; no listings, profiles or people | RLS; role matrix "Signed-out" checks |
| **Member** = confirmed email + profile, not suspended | **Jobs, Trips, Housing, Marketplace, Events, messaging, general communities/groups, the general directory and the AI assistant.** Can post, apply, join and message. Jobs, trips and events are pre-reviewed by a moderator before they are visible | `private.is_member`; `publish_student_activity`, `student_activity_response`; role matrix: member posts a job and a trip, another member applies and joins |
| **Verified student** = `@gisma-student.com` login, or a verified university address under a `students` domain | Everything a member gets, plus content limited to verified students (listings, jobs, trips, events, groups, directory visibility) and partner student offers | `private.is_verified_student`; audience guard triggers |
| Moderator | Review queue, activity review, content removal, suspensions of members | `private.is_moderator` (suspended moderators excluded) |
| Platform admin | Universities and domains, affiliation revocation, suspending staff | `private.is_platform_admin` |

Audience: new content defaults to **all members**. Only verified students can
choose "Verified students only" (shown only to them in the app, created in one
transaction). Content published before open registration keeps its
student-only audience until its author changes it.

## 2. Feature availability (honest status)

| Feature | Status |
|---|---|
| Registration, sign-in, profile, directory consent | Working on staging; real confirmation emails blocked on SMTP (§5) |
| Password recovery | Built; untestable end-to-end until SMTP |
| Account deletion and data export | Working (export completed by security fix F-09) |
| Housing, Marketplace | Working |
| Jobs, Trips, Events (members) | Working; moderator pre-review |
| Messaging, blocking, reporting | Working |
| Groups and group discussion | Working; group file upload off in store builds |
| University verification | Code flow, admin domains, requests working; **emails blocked on SMTP**; function fails closed (503) |
| Listing photos | Keep disabled until the bucket is private and signed-out and cross-audience reads are denied on staging |
| AI assistant | Feature-flagged off in store builds until the provider DPA is reviewed |
| External job feeds (Adzuna, Bundesagentur) | **Disabled** by decision |
| City lookup (Nominatim/Photon) | Off in store builds |
| Partner student offers | Working for verified students; no offers seeded |
| Business Hub, billing | Not built; strategy in the revenue document; billing stays off until authorised |
| PWA install and offline shell | Web build deployed to Cloudflare staging; install and offline behaviour still need a device check |

## 3. Database migrations (staging)

Staging `uptjcspizukpjcoayhtn` has every repository migration except
`20261124121000_private_listing_media_bucket` (held until photos qualify).

| Migration | Purpose | Rollback |
|---|---|---|
| 20261209100000 institution_verification | Institutions, domains, affiliations, emailed codes | `.down.sql` |
| 20261209110000 open_member_access | Members get the full product; audiences | `.down.sql` |
| 20261209120000 export_verification_data | GDPR export of the new data | `.down.sql` |
| 20261209130000 gismate_server_copy | Server messages say GISMATE | `.down.sql` |
| 20261209140000 admin_affiliation_lookup | Admins find affiliations to revoke | `.down.sql` |
| 20261209150000 am_i_platform_admin | App shows the admin panel only to admins | `.down.sql` |
| 20261209160000 audience_at_creation | Student-only content created atomically | `.down.sql` |
| 20261209170000 security_review_fixes | Independent review findings F-01…F-15 | `.down.sql` |

Rollback order: newest first. Exact-schema round trip proven for all eight
(`tests/staging-rollback.test.mjs`); a live rollback rehearsal on staging was
done for the first set on 9 Dec. For rollback once real users exist, follow the
data-preserving procedure in the infrastructure plan §7.

## 4. Gate matrix

| Gate | Status | Evidence |
|---|---|---|
| Staging schema = repository | **Pass** | Function/trigger/grant/policy fingerprints identical (security review §6) |
| Live role matrix on staging (rollback-only) | **75/75** | `tests/hosted/gismate-role-matrix-staging-rollback.sql`; no residue |
| Independent security review | **High and all Mediums fixed**; F-06 residual and F-13/F-18 open | GISMATE_SECURITY_REVIEW.md |
| Security advisor | 0 errors; 32 SECURITY DEFINER warnings examined one by one (all gated); leaked-password protection needs Pro (decision) | Security review §3 |
| Node tests | **195/195** | Local, 9 Dec |
| Deno (Edge) tests | **89/89** | Local, 9 Dec |
| Browser tests (3 workers) | **242 passed**, 18 project-specific skips, 0 failed (incl. PWA, admin, accessibility) | Local, 9 Dec |
| CI on the exact head | See §10 | GitHub Actions |
| Edge Functions on staging | institution-email **v2** (8-digit codes, timing floor; fails closed until SMTP), group-file-download v5, listing-photo-intake v16 | Deployed from the repository |
| Web hosting (Cloudflare Pages) | Staging live; member sign-in and city-filtered Ticketmaster results verified on 11 Dec | `scripts/build-cloudflare-web.mjs`, tests |
| Email (Auth + codes) | **Blocked**: domain + Brevo account (OWNER) | Domain and email doc |
| Legal | Drafts complete; **not reviewed by a lawyer**; operator data missing; authority depends on your establishment | Legal pack |
| Trademark | Due diligence prepared; applications drafted, **not filed** | Trademark doc |
| Stores | Existing records reused; Apple membership status and Play production access **not yet verified** (needs your sign-in) | Store prep |
| Physical devices | Not done (OWNER devices) | Store prep §8 |
| Backups and monitoring | Workflow exists on the release branch. Scheduled operation requires the workflow on the default branch, configured secrets, and a verified run and restore | Infrastructure §4, §6 |
| Production | **Paused, untouched, unauthorised** | Infrastructure §1 |

## 5. Web and email architecture

- **Web:** Expo web export → PWA post-processing (manifest, icons, offline page,
  service worker, security headers) → Cloudflare Pages. Preview builds bind to
  staging; a production build refuses to start unless it points at the
  production backend from an approved origin. Vercel remains the current host
  of `main` until the cutover; Vercel Hobby forbids commercial use, so
  Cloudflare Pages is required before any revenue.
- **Domains:** `gismate.com` primary, `gismate.de` secondary. Not purchased.
  Exact checkout prices with VAT, renewal and conditions will be shown before
  any purchase.
- **Email:** Brevo Free (300/day) over SMTP port 465 for Supabase Auth
  (confirmation, password recovery) and university codes. Needs the domain for
  SPF, DKIM and DMARC. DNSSEC on at the registrar/Cloudflare.

## 6. Staging acceptance

On 11 December 2026 an existing member signed in to `https://gismate-staging.pages.dev` and opened Life → Events. After deploying `external-data` v27 with JWT checks enabled, the Berlin filter returned 16 Ticketmaster listings and Hamburg returned 12. Switching back to Berlin and reloading returned 16 again. These counts describe that session only. Cloudflare reported `d5dc0bd` deployed and all four jobs passed in [CI run 48869282830](https://github.com/stanleymay20/Stuora-/actions/runs/48869282830).

The full two-account acceptance run below remains open. Use dedicated accounts for deletion. Group uploads also require a working cleanup schedule and proof that deletion removes stored files.

1. Member P signs up with a personal email, confirms, creates a profile, opts into the directory.
2. P posts Marketplace and Housing items, publishes a job and a trip; a moderator approves them.
3. Member Q (personal email) applies to the job and joins the trip; P sees the application; both message.
4. P tries to open an older student-only listing by link → refused.
5. P verifies a university address with an emailed 8-digit code → student-only items appear; P removes the address → they disappear again.
6. P requests a missing university; admin approves with a policy; P verifies.
7. Reporting: Q reports a message; moderator removes it; both get notices.
8. Password recovery email arrives and the link opens the app on web, Android and iPhone.
9. Account deletion: Q deletes the account; Q's content is gone; reports Q filed remain without Q's identity.
10. Listing photos: apply the private bucket migration on staging, verify access controls, then test upload, authorised viewing and removal.

Record each step with date, device and result. A failure keeps the beta closed.

## 7. Builds

| Platform | Profile | Version | Gate |
|---|---|---|---|
| Android (Play internal testing; current 0.1.5 build 6) | `play-internal` | 0.2.0, `versionCode` 9 | Staging acceptance |
| iOS (TestFlight internal) | `testflight` | 0.2.0, `buildNumber` 3 | Staging acceptance; Apple membership active |
| Store production | `store-production` | Same version | **OWNER go** |

Bundle and package stay `com.stuora.app`, so beta builds install over existing
installations. Builds need `eas login` (OWNER).

## 8. Production (OWNER go, one sitting)

Precondition: infrastructure option chosen (A or B), backups and restore drill
done, legal review done, staging acceptance passed.

1. Restore production; confirm Scroll University stays as you left it.
2. Take and verify a pre-change dump.
3. Apply all migrations in order (except the held media bucket until photos qualify); read back after each group; advisor clean.
4. Seed moderators, platform admin, approved universities.
5. Auth: SMTP, templates, redirect allow-list, signup hook on; password policy (minimum 10, mixed case and digits).
6. Edge Functions with production secrets.
7. Web: Cloudflare Pages production with the production variables and legal values; verify the deployed commit and a real sign-in.
8. Turn on production health checks and backups.
9. Store submission only after a separate go.

Rollback: infrastructure plan §7 (turn off, forward fix, then data-preserving schema rollback).

## 9. Open blockers

| Blocker | Type | Needs |
|---|---|---|
| Domain purchase (`gismate.com`, `gismate.de`) | Financial | Your approval after exact checkout prices |
| Brevo account | Authentication | You create/sign in; I configure |
| SMTP → real email tests (signup, recovery, codes, deletion confirmation) | Depends on the two above | — |
| Listing photos | Private media migration and audience-isolation checks | Verify before enabling |
| Operator details and supervisory authority | Legal | Establishment address and the list in the legal pack |
| Lawyer review | Legal | Reviewer |
| Trademark filings (DPMA/EUIPO) | Financial and legal | Your decision; drafts ready, not filed |
| Apple membership status/renewal, Play production access | Authentication | Your sign-in to both consoles |
| Device tests and beta builds | Physical devices, `eas login` | You |
| Infrastructure option A/B; leaked-password protection | Financial | Your decision |
| External penetration test | Financial | Your decision |
| Error monitoring provider | Decision | Your choice (free tier available) |
| Security F-06 residual, F-13, F-18 | Engineering | Planned (F-18 after the Cloudflare origin) |

## 10. CI evidence

Recorded on the exact head after the final push of this pack (see the commit
message and PR #56 checks). Earlier heads: `0cd745a` and `eda4e35` green on all
jobs.

## 11. Brand

GISMATE is the permanent product name, subject to trademark clearance before
commercial launch. It is an independent platform, not GISMA University; an
independence notice appears in the footer, terms and Impressum. Visual identity
(violet #5B34E6, cyan #19BAEF, ink #17152F; "G" mark app icon) is deliberately
distinct from GISMA's lime/navy palette; see the brand document and the design
system artifact.
