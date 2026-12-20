# Email from gismate.stanleyoseiwusu.com (2026-12-19)

**Status:** prepared. No account, DNS record or message has been created.

## DNS today (public lookup)

Namecheap nameservers. MX and SPF serve Namecheap email forwarding. No DMARC record. None of these change.

## Records to add, all under `gismate`

| Host in Namecheap | Type | Value | Known now? |
|---|---|---|---|
| `gismate` | TXT | Brevo verification code | No, Brevo shows it |
| shown by Brevo | 1 TXT or 2 CNAME | DKIM | No, Brevo shows it |
| `_dmarc.gismate` | TXT | `v=DMARC1; p=none; rua=mailto:<monitored address>` | Yes, except the address |

Choose Brevo's **manual** setup so nothing else is replaced. Move DMARC to `p=quarantine` after two weeks of clean reports.

## Owner steps

1. Create a Brevo Free account and add the domain `gismate.stanleyoseiwusu.com`.
2. Send the records Brevo shows (they are public values) for checking, approve them, then add them in Namecheap.
3. After Brevo verifies the domain: create an SMTP key. Type it only into the Supabase dashboard.
4. Staging → Authentication → SMTP: host `smtp-relay.brevo.com`, port 587, sender `no-reply@gismate.stanleyoseiwusu.com`, name `GISMATE`.
5. The same login goes into the Edge Function secrets `GISMATE_SMTP_HOST`, `GISMATE_SMTP_USER`, `GISMATE_SMTP_PASSWORD`, `GISMATE_MAIL_FROM`; that function uses TLS on port 465.
6. Turn off open and click tracking. Tracking rewrites sign-in links.

## Templates

- 13 account emails, German and English, in `supabase/auth-branding/`. Not installed. Dry run: `node scripts/stuora-auth-branding.mjs --plan`.
- University code email: German and English from this change.

## Delivery tests (staging, controlled inboxes: Gmail, Outlook, one German provider)

| # | Test | Pass |
|---|---|---|
| 1 | Confirm sign-up | Arrives within 2 minutes, not in spam; link works once |
| 2 | Headers | SPF, DKIM and DMARC pass; DKIM domain is the subdomain |
| 3 | Password reset | Link works once; old password refused |
| 4 | Link reused or expired | Clear message, no session |
| 5 | Link opened in another browser | Explains what to do |
| 6 | University code | Right code accepted; wrong, reused and 16-minute-old codes refused |
| 7 | Unknown address | Same answer as for a known one |
| 8 | Forwarding for the main domain | Still works |
| 9 | Over the daily limit | Users see a clear error; nothing is charged |

**Limits:** Brevo Free allows 300 a day and adds its own mark. The personal domain is visible to recipients.

## Order on the day (added 19 December)

1. Brevo account, domain, records checked and approved, DNS, verification.
2. **Before** switching sign-in email over: send one test message through the new SMTP login to the three inboxes. If headers fail, stop here; nothing depends on it yet.
3. Enter SMTP in Supabase staging, then install templates: `node scripts/stuora-auth-branding.mjs --plan` first. The plan of 19 December lists 12 fields and checksum `99b3c08b…d066386`; a different checksum means the templates changed.
4. Tests 1 to 9 with synthetic or own addresses. Record message headers without addresses.
5. Only then allow more than the test accounts.

**Back out:** clear the SMTP settings in Supabase staging; the built-in sender returns, with its very low limit. DNS records can stay.

**If the Brevo key leaks:** delete it in Brevo first, then create a new one and enter it in both places (Supabase Auth and the Edge Function secrets).
