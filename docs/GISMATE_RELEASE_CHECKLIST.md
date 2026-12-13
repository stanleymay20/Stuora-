# GISMATE release checklist (2026-12-13)

Every task still open before each release gate.

- **Owner:** **S** Stanley (owner decision, sign-in or payment), **C** Claude, **X** Codex, **L** a qualified legal adviser, **T** testers.
- **Cost:** €0 unless stated. Anything with a cost needs Stanley's explicit approval before it is incurred.
- **Evidence classes**, as in `GISMATE_EVIDENCE_REGISTER.md`: L local, M mocked, S live staging, D signed device, P production.
- External facts were checked on 2026-12-13; sources are at the end.

## A. Done (for orientation)

1. Independent security audit of PR #60–#62 (E-01–E-04, R-01–R-04), fixed and tested.
2. Employer migrations and E-04 applied to staging with rehearsals and before-and-after evidence (history 62).
3. Branch-scoped employer QA preview (PR #63), plus QA account tooling with hash-only SQL and manifest-UUID cleanup.
4. Staging schema proven identical to the repository, apart from the documented `geo_fold` escape.

## B. Private beta (15 voluntary testers: 5 Android, 5 iOS, 5 web)

| # | Task | Depends on | Owner | Cost | Evidence required |
|---|---|---|---|---|---|
| B1 | Decide the sender domain for authentication email | — | S | €0 for a subdomain you own; a new domain costs money | Decision recorded |
| B2 | Brevo free account; SPF, DKIM and DMARC on that domain | B1 | S (account, DNS), C (records) | €0 (free tier 300/day) | DNS records verified in Brevo |
| B3 | Supabase Auth custom SMTP (key typed by S in the dashboard) | B2 | S | €0 | Settings screenshot without the key |
| B4 | Auth acceptance with real mail: confirm, resend, recovery, 8-digit codes, expiry and replay, enumeration resistance, native callback | B3 | C | €0 | S, *real email* |
| B5 | Allow staging hosts for this session (`uptjcspizukpjcoayhtn.supabase.co`, `qa-employer-e04.gismate-staging.pages.dev`) | — | S | €0 | Connectivity check |
| B6 | Closed-window multi-user acceptance: sign-in, messaging, listings, applications, reporting, blocking, moderation, file privacy, isolation, export, deletion, cleanup | B5 | C | €0 | S, per test, with QA run manifest |
| B7 | Owner admin session in Chrome with the Claude in Chrome extension | — | S | €0 | Session confirmed in chat |
| B8 | Employer window ≤ 4 h: onboarding, approval, vacancy moderation, emergency shutdown through the app, suspension stops contact, revocation | B6, B7 | C + S | €0 | S |
| B9 | Concurrency test (20 runs), or recorded as inconclusive | B7 | C + S | €0 | S |
| B10 | Restore and configure the production project (currently paused) | Authorisation | S | €0 on Free; backups need Pro (see E2) | P smoke test |
| B11 | Apply all staging-proven migrations to production with the same rehearsal method | B10 | C, approved by S | €0 | P, before and after |
| B12 | Legal pack: Impressum with real operator details, privacy notice (GDPR Art. 13), terms, community rules, takedown and reporting contact | Operator details from S | S + L | Adviser fees, if used | Reviewed documents, not drafts |
| B13 | Off-site backup: weekly encrypted `pg_dump` (ops-monitor) running from `main` | Merge approval; repo secrets | S | €0 | First successful encrypted dump, plus restore test into a scratch project |
| B14 | Beta kit: consent form, tester instructions, feedback channel, data deletion at end | B12 | C drafts, S approves | €0 | Approved kit |
| B15 | Recruit testers (no contact without approval) | B14 | S | €0 | Opt-in records |
| B16 | Clean up leftover staging QA data (the old `qa-vbb` user and its Vault secrets) | B5 or SQL approval | C | €0 | Zero residue |

## C. Public beta

| # | Task | Depends on | Owner | Cost | Evidence |
|---|---|---|---|---|---|
| C1 | Genuine university verification with two real verified students (`real-two-student.spec.ts`) | Real volunteers | S + T | €0 | S with real accounts |
| C2 | Accessibility audit, WCAG 2.2 AA: automated axe pass in CI, then manual screen-reader and keyboard checks on web, iOS VoiceOver and Android TalkBack | — | C (axe in CI), T (manual) | €0 | Report plus fixes |
| C3 | BFSG applicability: services by a microenterprise (under 10 staff and ≤ €2 m turnover) are exempt, but WCAG 2.2 AA remains the target | Business facts | S + L | Adviser fees, if used | Written assessment |
| C4 | DE/EN localisation pass across Uni, Life and Business | — | C + native reviewer | €0 | Screenshots per locale |
| C5 | Performance budget: web bundle size, Lighthouse on the preview, cold-start on device, Supabase query plans for the catalogue | B5 | C | €0 | Report against budget |
| C6 | Leaked-password protection (advisor flag) | Plan check | S | May need a paid plan; verify | Advisor cleared, or risk accepted in writing |
| C7 | CSP enforcement (F-18) on web | — | C | €0 | Header test plus no console violations |
| C8 | Incident and disaster-recovery runbook rehearsal: restore from the dump, rotate keys, emergency employer shutdown | B13 | C + S | €0 | Timed rehearsal record |
| C9 | Monitoring: ops-monitor health checks running; alert route to S | B13 | S | €0 | First alert delivered |

## D. Web GA

| # | Task | Depends on | Owner | Cost | Evidence |
|---|---|---|---|---|---|
| D1 | Production domain (`gismate.com`/`.de` or an approved alternative) | Decision | S | Domain purchase (approval) | DNS plus TLS |
| D2 | VBB production authorisation, then live journeys for Berlin, Potsdam and Brandenburg an der Havel with attribution | VBB reply (request sent 2026-12-12) | S (terms), C (tests) | €0 | S, then P |
| D3 | Ticketmaster commercial permission, or keep it disabled | Correspondence (draft in `GISMATE_PARTNERS.md`) | S | €0 | Written permission |
| D4 | Adzuna and Bundesagentur: stay disabled until written permission | — | S | €0 | — |
| D5 | Legal review completed by a qualified person | B12 | L | Adviser fees | Signed-off documents |
| D6 | Load test at the expected beta-to-GA scale against staging | B5 | C | €0 | Report |
| D7 | Trademark position for "GISMATE" | — | S + L | Possible filing fees | Clearance note |

## E. Android GA

| # | Task | Depends on | Owner | Cost | Evidence |
|---|---|---|---|---|---|
| E1 | Play Console developer account with identity verification | — | S | **US$25 one-time** | Account active |
| E2 | Account type decision. A new personal account must run a closed test with ≥ 12 testers opted in for 14 continuous days. Organisation accounts are exempt but need a D-U-N-S number | E1 | S | €0 extra | Decision recorded |
| E3 | Signed release build (EAS free tier: limited low-priority builds per month) and version bump (app 0.1.7, versionCode 8) | E1 | C | €0 within free quota | D on physical devices |
| E4 | Closed test: 12+ testers for 14 days (if personal) | E2, E3, B15 | S + T | €0 | Play Console track history |
| E5 | Store listing, data-safety form, content rating, privacy policy URL | B12 | S + C | €0 | Console complete |
| E6 | Production access application and review | E4, E5 | S | €0 | Approval |

## F. iOS GA

| # | Task | Depends on | Owner | Cost | Evidence |
|---|---|---|---|---|---|
| F1 | Apple Developer Program membership | — | S | **US$99 per year** (local currency at enrolment) | Membership active |
| F2 | Signing certificates and profiles via EAS (Expo 2FA and credential protection confirmed by S) | F1 | S + C | €0 | Credentials in EAS |
| F3 | Signed build, TestFlight internal and external testing; version and build bump (build 2) | F2 | C + T | €0 within free quota | D, TestFlight records |
| F4 | App privacy labels, export compliance, review notes with demo access that is not a real student | B12 | S + C | €0 | App Store Connect complete |
| F5 | App Review submission | F3, F4 | S | €0 | Approval |

## G. Commercial and operational sustainability (beyond GA)

| # | Task | Owner | Cost |
|---|---|---|---|
| G1 | Supabase Pro for production (daily backups, 7-day retention, no pausing) | S | **US$25/month** (approval) |
| G2 | Remove "Sent with Brevo" branding, or move to a paid tier at scale | S | Paid add-on (later) |
| G3 | Partner and employer revenue model; EXIST application alignment | S | — |

## Option needing a decision: database-side acceptance via `pg_net`

The sandbox cannot reach staging. The staging database could instead call its own Auth and API endpoints through `pg_net`, as the earlier VBB checks did. QA passwords would be generated inside the database and kept in Vault, never passing through Claude.

**Trade-off:** access tokens would sit temporarily in `net._http_response` until purged. That conflicts with the standing rule on tokens, so it is **not** used without Stanley's explicit approval. Allowing the hosts (B5) is the cleaner route.

## Sources

- Google Play testing requirements: support.google.com/googleplay/android-developer/answer/14151465
- Play Console registration fee: support.google.com/googleplay/android-developer/answer/6112435
- Apple Developer Program fee: developer.apple.com/support/enrollment
- EAS plans: docs.expo.dev/billing/plans and expo.dev/pricing
- BFSG scope and microenterprise exemption: IHK guidance pages (for example ihk.de/emden, ihk.de/cottbus)
- Supabase backups: supabase.com/docs/guides/platform/backups and supabase.com/pricing
- Brevo free plan: help.brevo.com/hc/en-us/articles/208580669
