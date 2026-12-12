# GISMATE domain and email plan (prepared 9 Dec 2026, nothing purchased)

## 1. Availability (rechecked 9 Dec 2026, whois.com registry lookup)

| Domain | Status |
|---|---|
| gismate.com | Unregistered |
| gismate.de | Unregistered |

Availability can change at any time until registration; register both on the same day once approved.

## 2. Registrar comparison (published prices, December 2026; check the checkout total before paying)

| Registrar | gismate.com first year / renewal | gismate.de first year / renewal | Notes |
|---|---|---|---|
| **Cloudflare Registrar** | ~US$10.4 / same (at cost, no markup) | Not offered (.de not supported) | Free WHOIS redaction, registrar lock, DNSSEC; DNS already where the web app will be hosted |
| **INWX** (Berlin) | ~US$17.5 / same | ~€5 / €4.65 | German company and support; WHOIS privacy extra (~€5/yr, not needed for .de, which DENIC does not publish) |
| Porkbun | ~US$11.1 / same | (varies) | Free WHOIS privacy |
| Spaceship | ~US$10 / same | ~US$1.7 / ~US$4 | Low prices; newer |
| Namecheap | ~US$10 / ~US$14–16 | (varies) | Renewal rises after year one |

**Recommendation:** gismate.com at Cloudflare Registrar (at-cost renewal, same account as Pages and DNS) and gismate.de at INWX, pointed to Cloudflare DNS. Expected total: roughly **€15 a year** for both. Register in the operator's legal name, enable auto-renew, registrar lock and two-factor sign-in on both accounts.

Ownership protection: registrant = the operator (you or your company), not a developer; recovery email on a mailbox you control outside the domain; keep the account's 2FA recovery codes offline.

## 3. Email: Brevo Free (preferred, subject to these checks)

| Check | Result |
|---|---|
| Cost | Free, no time limit, 300 emails/day; unused sends do not roll over |
| Branding | Free-plan emails always carry a "Sent with Brevo" footer |
| SMTP | `smtp-relay.brevo.com`, port **465** (SSL/TLS) supported. Supabase Edge blocks 25/587, so 465 is required for university codes; the GISMATE function already speaks implicit-TLS SMTP |
| Credentials | Username = Brevo login email; password = a generated **SMTP key** (not the account password, not an API key) |
| GDPR | Brevo is an EU (France) company and acts as processor; DPA is Appendix 3 of its terms. Some sub-processors are in the US: review the sub-processor list when signing |
| Capacity | 300/day covers Auth (signup, reset) and university codes together. Supabase custom-SMTP Auth rate limit starts at 30/hour; keep it there at launch |

If Brevo is rejected at review, the code needs no change: Resend Free (100/day, 3,000/month) also offers port 465.

## 4. DNS records (after registration; Brevo shows the exact values)

| Record | Name | Value (shape) | Purpose |
|---|---|---|---|
| TXT | `@` | `brevo-code:<token>` | Proves domain ownership to Brevo |
| CNAME | `brevo1._domainkey` | `b1.<domain>.dkim.brevo.com` | DKIM key 1 |
| CNAME | `brevo2._domainkey` | `b2.<domain>.dkim.brevo.com` | DKIM key 2 |
| TXT | `@` | `v=spf1 include:spf.brevo.com ~all` | SPF (only if Brevo asks for it; one SPF record per domain) |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@gismate.com; adkim=s; aspf=r` | DMARC, report-only for the first 2–4 weeks |

After clean reports, move DMARC to `p=quarantine`, then `p=reject`. Sender: `GISMATE <no-reply@gismate.com>`. Reply-to: the published contact address. gismate.de: redirect web to gismate.com; for mail, publish `v=spf1 -all` and `v=DMARC1; p=reject` so nobody can send as gismate.de.

## 5. Wiring (staging first, then production after approval)

1. Supabase Auth → SMTP: host `smtp-relay.brevo.com`, port 465, user = Brevo login, password = SMTP key, sender `no-reply@gismate.com`, name `GISMATE`.
2. Edge secrets for `institution-email`: `GISMATE_SMTP_HOST`, `GISMATE_SMTP_PORT=465`, `GISMATE_SMTP_USER`, `GISMATE_SMTP_PASSWORD`, `GISMATE_MAIL_FROM="GISMATE <no-reply@gismate.com>"`.
3. Install the GISMATE Auth templates: `node scripts/stuora-auth-branding.mjs` (staging).
4. Auth redirect allow-list: the web origin(s) and `stuora://auth-callback`.
5. Set `EXPO_PUBLIC_STUORA_EMAIL_PROVIDER="Brevo (Sendinblue SAS, France)"` so the privacy notice names it.

The SMTP key is entered by you in the Supabase dashboard; it never goes into the repository, chat or a client build.

## 6. Delivery test plan (real mailboxes)

| # | Test | Pass when |
|---|---|---|
| 1 | Sign up with Gmail, Outlook.com, GMX/Web.de, iCloud and a university address | Confirmation arrives in the inbox (not spam) within 2 minutes; link signs in on web and on a phone |
| 2 | Password reset from each | One working reset; old password refused afterwards |
| 3 | University verification with a gisma-student.com address | Code arrives, is accepted once, expires after 15 minutes, 5 wrong tries lock it |
| 4 | Headers of one message per provider | `spf=pass`, `dkim=pass` (d=gismate.com), `dmarc=pass` |
| 5 | Account deletion | Account and personal data removed; signing in fails; same email can register again unless suspended |
| 6 | 31 requests in an hour | Supabase rate limit answers before Brevo's daily cap |
