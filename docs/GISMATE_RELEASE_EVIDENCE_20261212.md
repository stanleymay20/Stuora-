# GISMATE release evidence · 12 December 2026

**Hold public launch.** Baseline `beac250` on `release/gismate-ga`. This review branch proposes code and database changes. No production migration or release is authorised by this record.

## P0 · Access and end-to-end testing

GitHub reported admin for the owner and read for the removed collaborator. Earlier checks recorded owner-controlled merges and a main-only production environment. An environment gate covers workflows that actually reference it. Confirm all provider integrations, shared credentials, tokens and signing rights separately before asserting exclusive deployment control. CODEOWNERS covers this branch. This change adds the missing pull-request CI trigger for the GA target.

Supabase organisation showed one owner. Vercel team membership showed one owner, but its project listing disagreed with the visible preview dashboard. Direct project access remains unverified. Expo showed one owner with two-factor authentication disabled. Enable it and secure recovery codes privately before store submission. Verify Cloudflare account members, Pages deployment permissions, Vercel project roles and hooks, Expo tokens, signing keys, Apple Users and Access, Google Play users and service accounts. Do not copy secrets into evidence.

Earlier staging checks passed 75 role assertions and 5 photo isolation assertions in rolled-back transactions. One real verified member session demonstrated Events and journeys. This does not establish two independent login sessions. The older test account remains reserved for owner-authorised cleanup. No real marketplace supply was established.

| Acceptance area | Evidence | Required before beta |
|---|---|---|
| Identity | Existing session and SQL role tests | Two independent, controlled mailboxes and a separate moderator. Verify confirmation, recovery, expired code, revocation and logout on each device. |
| Listings and messaging | Local SQL fixtures and existing browser specifications | Use isolated staging with consent and genuine content. Check other-account edit denial, private messages, blocking and archival. Never seed the public feed. |
| Moderation | Database matrix | Verify reporter isolation, review, suspension, reinstatement and denial for ordinary members through real sessions. |
| Files | Private listing-media bucket and SQL read isolation | Keep uploads off until scanner and cleanup are scheduled and evidenced. Test approved harmless file, outsider denial, membership removal, expiry, export and deletion. |
| Deployment | Staging alias reachable | Read exact deployment URL and commit from provider. Validate actual build and origin. Hosted test needs verified checkout SHA and explicit write consent. Do not run it against a shared public catalogue. |

### Email

Custom SMTP was off. [Supabase built-in service](https://supabase.com/docs/guides/auth/testing-auth-flows) is limited to organisation addresses. Never give testers infrastructure access to work around that. Existing provider delivery has not been requalified. Existing private mailboxes need confirmed ownership, permitted transactional use, capacity and a dedicated sender. Do not reuse another product's credentials. [Brevo Free](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan) offers 300 sends per day subject to account approval and domain authentication. No provider activated.

Use an approved existing subdomain with sender alignment, SPF, DKIM and DMARC. Test TLS, bounces and delivery to controlled external inboxes. Configure Supabase Auth separately from the university-code Edge Function. Verify web and mobile callback allowlists, recovery, one-time code expiry and replay rejection. Do not lower rate limits or confirmation requirements to pass tests.

## P1 · Original vacancies

The proposed Jobs screen accepts employer requests from confirmed members with profiles. A work-domain match is only a prerequisite. A separate platform administrator must independently confirm registration, domain ownership and representative authority using a published company channel. Reject unverifiable applications. The server supplies the approved name. Every job still requires vacancy moderation. Member submissions remain independent and receive no employer badge. Reviewers must check scope, pay, contact safety, expiry and permission to publish each vacancy. Revoke questionable approvals and separately remove affected posts through moderation.

Apply the reviewed employer migration only on isolated staging first. Set EXPO_PUBLIC_GISMATE_EMPLOYERS=enabled for a test or staging build. The switch is off by default and controls UI only. Applying the migration enables its authenticated RPCs. The rollback refuses to remove existing application data. Before opening, check retention, appeal and re-verification processes, including work email changes. Record the sources checked and decision date in a restricted review log, never a public issue.

## P2 · Student participation

See [voluntary trial](GISMATE_BETA_PROGRAMME.md). No recruitment until the owner clears P0.

## P3 · External providers

| Source | Access and permissible scope | Decision |
|---|---|---|
| Adzuna | Credentials present. Provider correspondence requires a commercial licence for login-gated display. Public plans and trial calls do not clear that restriction. | Disabled until written authorisation and budget approval. |
| [BA Germany](https://www.arbeitsagentur.de/nutzungsbedingungen-jobboerse) | No republication permission established. Previous partnership request declined. | Link to official search only. No scraping. |
| [Arbeitnow](https://www.arbeitnow.com/blog/job-board-api) | European vacancies, no API key for public endpoint. Commercial use requires contacting the operator about a monthly fee. No redistribution or attribution agreement obtained. | No ingestion. |
| [Careerjet](https://www.careerjet.com/partners/api/terms-and-conditions) | Free partner search for referring users to Careerjet. No independent job database, resale, AI training or standalone redistribution. [FAQ](https://www.careerjet.com/faqs) requires fixed outbound IP. | Confirm approval, IP, end-user data terms, branding and intact links first. No current zero-cost path verified for this backend. |
| [SmartRecruiters](https://developers.smartrecruiters.com/reference/v1listpostings) | Company-specific published postings. Technical availability does not grant onward distribution rights. | Only with explicit employer and applicable platform permission covering fields, attribution, expiry, withdrawal and mobile/web reuse. |
| VBB | Three signed-in test routes from Berlin, Potsdam and Brandenburg an der Havel to the Potsdam campus succeeded. Results are from the test system. | Production request sent. Wait for approval and owner acceptance of terms. Retain source credit and official planner. |
| Ticketmaster | Berlin 16 links, Potsdam zero, Berlin 16 on return. No ticket availability guarantee. Provider links and text attribution visible. | Hold production clearance until key-specific limits, brand treatment, territory, removal process and monetisation scope are confirmed. |

[Ticketmaster FAQ](https://developer.ticketmaster.com/support/faq/) says 2 requests/second while the [Discovery manual](https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/) lists 5. Both report 5,000 daily. The proposed service-only database gate reserves one slot per upstream attempt with at least 510 ms between admissions and 4,500 per rolling 24 hours per database. Use a dedicated key per environment or enforce a shared budget. Cache hits consume no provider slots. Apply the budget migration before the function. Roll back the function first and retain the counter until its window expires. A 30-minute cache is an implementation choice. [Terms](https://developer.ticketmaster.com/support/terms-of-use/) require reasonable retention, privacy disclosure and removal on request within 24 hours. Assign a monitored contact and test suppression including cached results before launch. No resale or ad monetisation assumed.

## P4 · Sustainability

Start with employer-approved submissions and track approved vacancies, time to review, withdrawals and genuine applications in aggregate. Invite other providers only with permission to publish and a named contact for corrections. Explore opt-in paid recruitment tools after demand and rights are established. Keep editorial ranking independent. No partner or revenue claims.
