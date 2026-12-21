# Dedicated GISMATE domain and transactional email (2026-12-20)

**Status (updated 21 December 2026):** netcup confirmed successful registration of `gismate.de` at 08:28 CET. Registrar-panel settings, authoritative DNS/delegation and sender qualification still require verification and separate owner decisions. No new DNS records, mailboxes, Brevo account changes, SMTP keys or deployments have been verified. This replaces the earlier personal-subdomain proposal. No production authorization.

## Proposed names (not live)

| Purpose | Proposed name |
|---|---|
| Member portal | `https://gismate.de` |
| Employer portal (only if distinct origin is supported and qualified) | `https://employer.gismate.de` |
| Transactional sender | `no-reply@notify.gismate.de` |
| Inbound contact | `hello@gismate.de`, `support@gismate.de`, `privacy@gismate.de`, `employers@gismate.de` |
| QA web | Existing QA preview; do not attach the public apex to staging |

Do not publish the operator's contact details until the actual addresses work and counsel approves the complete legal pack. Do not edit the existing personal-domain DNS. A second domain is optional, not part of this rollout.

## Gate D1 — control and DNS delegation

1. Confirm current domain control in the registrar panel and DENIC status (registration confirmed by netcup email, not DNS qualification). Save current zone records and delegation; store registrar recovery details privately and enable account MFA.
2. With owner approval, add **only** `gismate.de` as a Cloudflare zone on the intended account. Use the actual assigned nameservers; do not guess them. Review all imported MX/TXT/CAA and other records. Do not add a website origin or attach a Pages custom domain yet.
3. At netcup, verify the domain uses the new CloudDNS panel or existing-domain panel; follow the matching instructions. Confirm nameservers serve the zone and complete DENIC's predelegation check before changing delegation. Keep old zone available during propagation.
4. DNSSEC: check for an existing parent DS and safely retire old signing/delegation in correct order before changing nameservers. After Cloudflare is authoritative, enable signing there; use only the registrar-supported matching public-key/algorithm/flags or DS workflow, verify DNSSEC validation. Netcup CloudDNS documents a DNSKEY workflow and says direct DS entry is unsupported; verify actual compatibility with Cloudflare before proceeding. Never publish an unmatched key. If unable to validate, stop and resolve with registrar.
5. Check authoritative NS, SOA, DNSSEC and external resolution; record redacted evidence in the readiness register. If validation breaks, follow the provider-supported safe rollback and retest, not a blind DNS toggle.

Sources: [Cloudflare custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/), [Cloudflare nameservers](https://developers.cloudflare.com/dns/nameservers/), [netcup nameservers (CloudDNS)](https://www.netcup.com/de/helpcenter/dokumentation/domain/eigene-nameserver-cloud-dns), [netcup DNSSEC (CloudDNS)](https://www.netcup.com/de/helpcenter/dokumentation/domain/dnssec-cloud-dns).

## Gate D2 — inbound mail

- For a low-cost start, Cloudflare Email Routing can forward the four proposed contact aliases to an owner-selected verified inbox, with **no catch-all**. It is inbound forwarding, not a branded outbound mailbox.
- Verify each external alias from a separate inbox; handle privacy requests only in the approved private inbox. Select an actual outbound mailbox or verified send-as service before promising branded replies. Check whether replies expose the personal inbox.
- Add only provider-issued MX and TXT records, avoid duplicate SPF records at the same hostname. Configure monitored DMARC reporting and sender policy appropriate to the actual verified mailflow. Keep inbound root mail separate from the transactional sender; don't use the personal-domain forwarding infrastructure.
- Never put a real destination mailbox, SMTP secret or verification token into a public commit.

Source: [Cloudflare email DNS records](https://developers.cloudflare.com/dns/manage-dns-records/how-to/email-records/).

## Gate D3 — transactional sender qualification

1. Owner creates or selects a Brevo account on an approved plan; check sender approval, DPA, budget and quota. Add **`notify.gismate.de`** (not the apex and not the earlier personal domain).
2. In manual DNS authentication, use exactly the provider-issued Brevo verification TXT, DKIM TXT/CNAME and DMARC entries. Set mail-related CNAMEs DNS-only where required. No fabricated keys, duplicate SPF/DMARC or changes to unrelated subdomains. DNS names must be interpreted relative to the correct Cloudflare zone.
3. Verify ownership and domain authentication in Brevo. Register `no-reply@notify.gismate.de` as sender. Use a valid monitored Reply-To if supported. Turn off link/open tracking for auth mail; link scanning and rewritten or consumed one-time links must be tested.
4. Create dedicated staging SMTP credentials with least privilege; owner enters only in private dashboard. Use distinct production credentials when separately approved. SMTP password/key must not appear in reports, chat or source.
5. Before any staging change, follow G1–G5 and the existing staging deployment approval. Capture prior auth/Site URL, redirects, SMTP sender/settings and Edge settings (no secrets in proof), and verify rollback ability. Ensure staging callbacks stay on exact approved staging hosts and native app schemes; never send staging links to the public domain.
6. In staging Supabase Auth custom SMTP: `smtp-relay.brevo.com`, port 587 (STARTTLS), sender `no-reply@notify.gismate.de`, sender name GISMATE, provider-issued SMTP login/key. The university code Edge Function uses `GISMATE_SMTP_HOST`, `GISMATE_SMTP_USER`, `GISMATE_SMTP_PASSWORD`, `GISMATE_MAIL_FROM` and TLS on port 465 per current runbook; verify actual code/config before changing either. Configure sender and tests with the exact current functions. No production changes.
7. Dry-run auth templates using `node scripts/stuora-auth-branding.mjs --plan`. Compare exact template fields and checksum to reviewed candidate. Install only reviewed templates in staging with authorization.

Brevo's free plan currently advertises 300 sends/day and a retry queue for transactional messages when exhausted. **Do not treat this as a hard application-level fail-closed limit:** a queued confirmation or university code may arrive after expiry. Establish an application/provider rate-limit safety margin, alert and stop sends before exhaustion, use mock/synthetic quota and expired-link tests (not a live quota flood), and test clear retry messaging. No paid upgrade without approval.

Sources: [Brevo domain authentication](https://help.brevo.com/hc/de/articles/12163873383186), [Brevo SMTP ports](https://help.brevo.com/hc/en-us/articles/10905415650322), [Brevo SMTP keys](https://help.brevo.com/hc/en-us/articles/7959631848850), [Brevo free plan limits](https://help.brevo.com/hc/en-us/articles/208580669), [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [Supabase redirects](https://supabase.com/docs/guides/auth/redirect-urls).

## Gate D4 — acceptance

| Test | Pass |
|---|---|
| Inbound | Every proposed alias reaches the approved inbox; reply policy verified |
| Confirm sign-up | Real email arrives; correct staging link, one-time confirmation; sign-in works |
| Authentication headers | Expected SPF, DKIM and DMARC results recorded without addresses or secrets |
| Password recovery | Real recovery email; link works once; old password fails |
| Expired, scanned, reused, cross-device links | Safe, understandable recovery path; no unintended session |
| University verification | Correct code accepted; wrong, late and reused codes refused |
| Unknown address | No account enumeration |
| Quota/failure | Mock failure and queue-delay cases do not grant authorization; clear recovery, no unapproved spend |
| Regression | Existing staging hosts; no change to unrelated personal-domain services |
| Rollback | Restore preserved staging sender/templates/settings; revoke new keys if compromised; no production changes |

Controlled synthetic accounts only. Qualify delivered email using own/test inboxes across major providers. Do not claim acceptance from DNS records or CI alone. Do not send marketing or bulk mail.

## Gate D5 — public domain release

Until all independent GA acceptance, legal and owner gates pass, do not point the public apex at QA or production. When the proper production Pages project and commit are confirmed and owner explicitly approves launch: attach custom apex in Pages project, verify actual issued TLS/HTTPS, CORS/origin allowlists, CSP, exact auth callbacks, mobile deep links and employer routing; perform signed-in and signed-out smoke tests in the correct environment. Plan DNS and app rollback with evidence. A public employer subdomain or redirect is optional; do not introduce a new origin without isolation/auth acceptance. The domain can be owned and authenticate transactional email without publishing the app.
