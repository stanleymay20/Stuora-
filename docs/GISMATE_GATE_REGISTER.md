# GISMATE release register · 12 December 2026

**Hold public launch and volunteer onboarding.** [PR 60](https://github.com/stanleymay20/Stuora-/pull/60) at 4fa3ad50f42513c4a14054fa4cc6c15b53b76bfb has [four passing jobs](https://github.com/stanleymay20/Stuora-/actions/runs/48970796485). This local follow-up has separate evidence. No merge, hosting change, remote migration, provider activation, outreach or spend.

| Requirement | Finding and evidence | Open gate |
|---|---|---|
| 1–2 | [Prior email inventory](GISMATE_RELEASE_EVIDENCE_20261212.md), [SMTP implementation](../supabase/functions/institution-email/core.ts), [local results](GISMATE_GATE_TESTS.txt) | Mailbox control, DNS, approved relay, confirmation and recovery delivery and signed link tests |
| 3–5 | [Access inventory](GISMATE_RELEASE_EVIDENCE_20261212.md) and checks below | Owner 2FA verified. Provider rights remain open |
| 6–9 | [Trial runbook](GISMATE_TRIAL.md), [tests](../tests/database-gismate.test.mjs), [SQL](../supabase/migrations/20261212120000_employer_review.sql) | Independent human review and owner approval before any migration |
| 10–12 | [32-case ledger](GISMATE_SKIP_LEDGER.md), [three-session protocol](GISMATE_TRIAL.md) | No independent student pair, non-admin moderator or signed native evidence. Browser fixture results only |
| 13–14 | [Measured sample](GISMATE_JOBSEARCH_20261212.json), [recheck script](../scripts/check-jobsearch-de.mjs), [other sources](GISMATE_RELEASE_EVIDENCE_20261212.md) | No suitable German feed qualified |
| 15–16 | [VBB test access](https://mail.google.com/mail/u/0/#all/1a26598bc21675dc), [unsent Ticketmaster request](GISMATE_PARTNERS.md) | No production clearance or authority to contact |
| 17–19 | [Five places per platform, consent and feedback forms](GISMATE_BETA_KIT.md) | Fill privacy and contact details, pass gates before recruiting |
| 20–22 | [Funding, employer and sponsorship plan](GISMATE_PARTNERS.md) and this register | No funding, applications or partnerships claimed |

## Identity and access

On 12 December the [GitHub effective permission endpoint](https://api.github.com/repos/stanleymay20/Stuora-/collaborators/berkehanyercizen/permission) returned read. No repository write or administrative grant for this identity. Read access is not complete exclusion. Review deploy keys, installed apps, workflow approvals, secrets ownership and shared tokens separately. Preserve evidence and keep the owner as administrator.

[Vercel](https://vercel.com/dashboard) returned one owner in the queried team but project lookup for stuora-preview returned 404. Verify project identity, individual permissions, tokens and deploy hooks. [Cloudflare](https://dash.cloudflare.com/) account members, Pages permissions and build hooks unresolved. [Supabase staging](https://supabase.com/dashboard/project/uptjcspizukpjcoayhtn) recorded one organisation owner previously. New read-only SQL returned one verified profile, zero public buckets and no employer_requests table. This does not establish token custody. Reproduce with

```sql
select count(*) filter(where student_status='verified') verified_profiles,
 to_regclass('private.employer_requests') is_installed,
 (select count(*) from storage.buckets where public) public_buckets
from public.profiles;
```

[Expo membership](https://expo.dev/accounts/stuora/members) on 12 December 2026 showed one member, scrolllibrary, with Owner role and 2FA Enabled after owner enrolment. No recovery codes accessed. The [organisation access-token page](https://expo.dev/accounts/stuora/settings/access-tokens) showed the GitHub App robot for @stanleymay20 with no access tokens. This does not exclude personal tokens, app integrations, external CI or copies of signing credentials.

[Expo organisation security](https://expo.dev/accounts/stuora/settings/security) · 12 December 2026. With owner approval, switched Protect production environment variables and Protect credentials from off to on. Both showed enabled after a fresh page reload. Release Manager or higher is now required across the organisation to view and manage production-only variables and build, submission and push credentials. This does not establish custody of previous copies or restrict variables shared across environments. No robot role elevation or token changes.

Expo warned that Developer-level GitHub workflows may lose access to these resources. The two tracked [EAS workflows](../.eas/workflows/) are manual staging workflows using preview variables and remote signing credentials. Run signed builds only with an authorised release account after approval. No build, submission or live signing test was started. The unsigned simulator job targets a test backend.

Local Expo iOS prebuild generated GISMATE.xcodeproj with GISMATE.xcscheme, GISMATE.app, com.stuora.app and stuora callback scheme. Corrected stale simulator target references and both internal TestFlight labels in the local patch. Two added tests failed before the fixes and all six [mobile workflow checks](../tests/ios-testflight-release.test.mjs) passed afterwards. Xcode compile, simulator launch, signed devices and store review remain unverified.

[Apple](https://appstoreconnect.apple.com/access/users) and [Play](https://play.google.com/console/) require the correct owner account, app-level roles, API users and signing rights checked. Until all paths are reconciled, independent deployment exclusion remains unproved.

## SMTP qualification and acceptance

[Supabase default SMTP](https://supabase.com/docs/guides/auth/auth-smtp) is unsuitable for independent testers. The previous Resend pause has no verified recovery. Do not repurpose personal or other-product mailboxes. [Brevo Free](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) is a conditional fit at 300 messages a day across uses. For planning, 15 testers × four sends × two attempts consumes 120 messages. Check actual transactional activation and Supabase project limits. Keep tracking off for authentication links.

Require an owner-approved sender domain, permission for transactional email, no paid options and a privacy review. Use [Brevo DNS instructions](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC) for proof, DKIM and DMARC. Check existing SPF and return-path alignment. Never publish duplicate policies. Confirm provider authentication and inspect received headers for aligned DMARC and DKIM plus SPF results. Use separate revocable secrets for Supabase Auth and institution-email. The latter requires [implicit TLS on 465](https://help.brevo.com/hc/en-us/articles/10905415650322-Which-SMTP-port-should-I-use-Port-587-465-or-2525) and AUTH PLAIN. Compatibility, egress and bounces require live checks.

Use controlled inboxes only after approval. Verify no pre-confirmation member access, same-device PKCE exchange on cold and warm starts, rejection on wrong device, reuse, cancellation and expiry. Test recovery password change, old-password refusal, logout and session isolation on web and both signed builds. Confirm expected Supabase Auth TTL from settings separately. The measured 900 seconds applies only to university verification. Record UTC, build, platform, result and redacted provider response, never links, tokens, codes or recipient addresses.

## Vacancy and event rights

On 12 December the [JobSearch API](https://jobsearch.api.jobtechdev.se/swagger.json) returned 233 distinct overseas ads in three pages. All provided countries and none named Germany. This measures overseas workplace labels at one point, excluding any separately coded remote eligibility. A text query alone is misleading. [JobSearch](https://data.arbetsformedlingen.se/dataservice/jobsearch/) and [JobStream](https://data.arbetsformedlingen.se/dataservice/jobstream/) publish under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Do not assume trademark, personal data or third-party rights. Credit Platsbanken, link to source and omit private contacts, logos and copied descriptions. No guaranteed update latency or mandatory takedown interval verified. Before ingestion prove withdrawal handling through removal events and reconciliation, suppress missing or expired ads, invalidate caches and fail closed on stale sync. No German sample for a freshness estimate.

[EURES](https://eures.europa.eu/eures-services/help-and-support_en) remains a referral option pending written reuse terms. [Remotive](https://remotive.com/remote-jobs/api) delays its feed 24 hours and restricts gating and onward submission. Keep it out of the signed-in feed. Prefer authorised direct vacancies. Keep Adzuna disabled, VBB test-only and Ticketmaster commercial launch on hold under its [terms](https://developer.ticketmaster.com/support/terms-of-use/).

## Follow-up verification · 12 December 2026

[Read-only staging preflight](../tests/hosted/acceptance-role-counts.sql) counted 0 eligible students without staff roles, 0 eligible moderators without admin rights and 1 eligible admin. A single verified profile is not evidence of an ordinary student session. Before testing obtain two consenting, separately verified students and a separate authorised moderator. Do not assign roles to volunteers or use the admin to fill multiple seats.

On fa7485f the pending-vacancy test failed because moderator approval succeeded after trial closure. The follow-up database trigger rechecks the grant and server window before publication. The local suite now passes 27/27, including denial after closure and revocation, rejection while revoked and empty rollback. Existing published jobs still require independent moderation. The local change has no remote CI or staging result. PR 60 remained a draft at 4fa3ad5. The latest Gmail search found test-system correspondence only for VBB and no new Ticketmaster commercial clearance.

## SMTP and session checks · 12 December 2026

[University SMTP sender](../supabase/functions/institution-email/core.ts) now validates the envelope before writing any SMTP command and requires the relay to advertise AUTH PLAIN after EHLO. It rejects inconsistent response codes, extra buffered responses and stalled writes. The two regression tests failed on fb750a8 and passed after the change. All 12 Deno tests used local fixtures. There was no connection to Brevo or delivery to a mailbox. Supabase Auth email delivery is separate. Require a dedicated approved sender, DNS control and a real delivery check on both paths before enabling testers.

[Three-session staging check](../tests/hosted/browser/role-isolation.spec.ts) is a separate manual Playwright test. It checks server-reported roles and three distinct user IDs, rejects admin substitution, verifies that only the moderator sees the review queue and waits for both moderator read APIs. Sign-ins create Auth sessions and logs. No accounts, content or privilege changes are part of the test. The browser request filter is a test safeguard. It does not replace server authorisation or a trusted build. Never enable tracing, credentials in shell history or shared debug output.

1. Recheck [role counts](../tests/hosted/acceptance-role-counts.sql). Latest result remains zero ordinary verified students, zero independent moderators and one admin. Do not start until two consenting verified students and a non-admin moderator each have an existing isolated profile.
2. With explicit staging sign-in authority, verify the immutable provider deployment URL and full SHA against the reviewed checkout. Set STUORA_STAGING_PREVIEW_URL and STUORA_VERIFIED_DEPLOYMENT_SHA. Leave STUORA_STAGING_ACCEPTANCE unset. Set GISMATE_ROLE_CHECK to I_APPROVE_STAGING_SIGNINS only for this check.
3. Inject the three controlled email/password pairs through an approved private runner using prefixes STUORA_TEST_STUDENT_A, STUORA_TEST_STUDENT_B and STUORA_TEST_MODERATOR with suffixes _EMAIL and _PASSWORD. Do not put credentials in the repository or chat.
4. Run only the role-isolation spec using playwright.hosted.config.ts. Close the test sessions and verify expiry or revocation before reuse. This does not authorise the separate content-writing scenario. Do not run that scenario on a shared feed.

Seven local tests of preview identity, role separation and request restrictions passed. TypeScript passed and Playwright discovered the new spec. No live three-session or signed-device result is claimed. PR 60 remained a draft at 4fa3ad5. The latest scoped mailbox search found VBB test-system correspondence only.
