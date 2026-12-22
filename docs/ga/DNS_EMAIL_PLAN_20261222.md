# gismate.de: DNS and transactional email configuration plan (22 Dec 2026)

Status: **prepared, nothing changed.** Registration is confirmed (netcup, 21 Dec 2026 08:28 CET, owner
confirmation 22 Dec). No DNS record, nameserver, mailbox, sender, SMTP setting or purchase has been made.
Every change below needs the owner's approval of the exact values first. The procedure and gates are
in `EMAIL_BREVO_SETUP.md` (D1-D5); this file is the concrete record set and test plan for those gates.

## 1. Names

| Purpose | Name | Kind |
|---|---|---|
| Public web app (later, at the public release, D5) | `gismate.de`, `www.gismate.de` | Web origin; www redirects to apex |
| General contact | `hello@gismate.de` | Inbound alias |
| Support | `support@gismate.de` | Inbound alias |
| Privacy requests (GDPR) | `privacy@gismate.de` | Inbound alias to a private inbox |
| Transactional sender (Auth mail, university codes) | `no-reply@notify.gismate.de` | Outbound only, on a sub-domain so its reputation and policy stay separate from the apex |
| DMARC reports | `dmarc@gismate.de` | Inbound alias (proposed) |

## 2. Record set (values marked PROVIDER come from the provider's dashboard at setup time; never guessed)

| # | Host | Type | Value | Gate | Notes |
|---|---|---|---|---|---|
| 1 | `gismate.de` | NS (at netcup) | PROVIDER: the two nameservers Cloudflare assigns | D1 | Delegation; only after the zone review |
| 2 | `gismate.de` | DS (at netcup) | PROVIDER: Cloudflare DNSSEC DS, after signing is active | D1 | Remove any old DS first, in order |
| 3 | `gismate.de` | MX ×3 | PROVIDER: Cloudflare Email Routing MX | D2 | Inbound aliases only, no catch-all |
| 4 | `gismate.de` | TXT (SPF) | PROVIDER: Email Routing SPF (`v=spf1 include:… ~all`) | D2 | Exactly one SPF record at the apex |
| 5 | `_dmarc.gismate.de` | TXT | `v=DMARC1; p=none; rua=mailto:dmarc@gismate.de; adkim=s; aspf=s` | D2 | Start in monitoring mode; tighten after 2-4 weeks of clean reports |
| 6 | `notify.gismate.de` | TXT | PROVIDER: Brevo ownership code | D3 | |
| 7 | PROVIDER (Brevo DKIM selector hosts) | CNAME or TXT | PROVIDER: Brevo DKIM | D3 | DNS-only (not proxied) |
| 8 | `notify.gismate.de` | TXT (SPF), if Brevo requires it | PROVIDER | D3 | One SPF record at this host only |
| 9 | `_dmarc.notify.gismate.de` | TXT | `v=DMARC1; p=quarantine; rua=mailto:dmarc@gismate.de; adkim=s; aspf=r` | D3 | Auth mail is only sent here, so a stricter policy can start sooner; `p=none` first if Brevo's alignment is not yet verified |
| 10 | `gismate.de`, `www` | Pages custom domain (CNAME flattening) | PROVIDER: the **production** Pages project only | D5 | Never a staging or QA project (owner rule) |
| 11 | `gismate.de` | CAA | `0 issue "letsencrypt.org"`, `0 issue "pki.goog"` (Cloudflare's CAs), `0 iodef "mailto:privacy@gismate.de"` | D5 | Check Cloudflare's current CA list on the day |

Until D3 is complete, Supabase Auth keeps its current sender. Production SMTP stays off until separately
authorized.

## 3. Supabase Auth email (staging first)

- Staging project `uptjcspizukpjcoayhtn` only: custom SMTP `smtp-relay.brevo.com:587` (STARTTLS), sender
  `no-reply@notify.gismate.de`, name GISMATE, PROVIDER SMTP login and key entered by the owner in the
  dashboard (never in chat or GitHub).
- Site URL and redirect allow-list unchanged for staging; the templates stay as in
  `scripts/stuora-auth-branding.mjs`.
- Link and open tracking off for Auth mail (links must not be rewritten).
- Rate limits: keep Supabase's Auth email rate limit; Brevo daily quota checked against beta size.

## 4. Verification (after each gate; read-only commands)

```
dig +short NS gismate.de @1.1.1.1            # D1: Cloudflare nameservers
dig +dnssec gismate.de SOA @1.1.1.1          # D1: ad flag once DS is live
dig +short MX gismate.de @1.1.1.1            # D2
dig +short TXT gismate.de @1.1.1.1           # D2: exactly one v=spf1
dig +short TXT _dmarc.gismate.de @1.1.1.1    # D2
dig +short TXT notify.gismate.de @1.1.1.1    # D3
dig +short TXT _dmarc.notify.gismate.de @1.1.1.1
```

Delivery tests (D4), with **synthetic accounts only** and owner-controlled test inboxes at two providers
(for example Gmail and Outlook), in EN and DE:

| Flow | Expected | Recorded (no addresses, no secrets) |
|---|---|---|
| Registration confirmation | Arrives within 2 min, not in spam; link confirms the account | Arrival time, folder, SPF/DKIM/DMARC result, link works |
| Password recovery | Arrives; link sets a new password once; second use refused | Same |
| University verification code | Code mail arrives for a synthetic university address the owner controls; wrong code refused; limits hold | Same |
| Inbound aliases | hello@, support@, privacy@, dmarc@ reach the approved inboxes; no catch-all | Per alias: delivered yes/no |
| Spoofing | A message forged as `no-reply@notify.gismate.de` from another server is rejected or quarantined once policy is enforcing | Result |

Each result is recorded as LIVE with date and provider, and the synthetic accounts are deleted afterwards.

## 5. Owner approvals needed (one decision each)

1. Add `gismate.de` as a Cloudflare zone (free plan) and later switch the nameservers at netcup (D1).
2. Cloudflare Email Routing for the four aliases and the target inbox(es) (D2; free).
3. Brevo account and plan for `notify.gismate.de` (D3; the free tier's daily limit must fit the beta),
   including its DPA.
4. Apply records 1-9 with the provider values shown in the dashboards at that time.
5. Staging Auth custom SMTP (section 3), then the D4 delivery tests.
6. Later, separately: production SMTP, and the public origin (records 10-11, D5).
