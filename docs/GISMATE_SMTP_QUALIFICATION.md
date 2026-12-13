# Transactional email: free SMTP qualification (2026-12-13)

**Status:** technically qualified at €0; **blocked** on a sending domain that GISMATE owns. No account has been created and nothing has been sent or configured.

## Why custom SMTP is mandatory

Supabase's built-in mailer is rate-limited to a few messages per hour. Supabase recommends moving any live application to a custom SMTP provider. Without one, confirmation, recovery and resend cannot be tested at real volume.

## Candidates (free, permanent tiers; checked 2026-12-13)

| Provider | Free allowance | Notes |
|---|---|---|
| **Brevo** (recommended) | 300 emails/day, no time limit, no card | SMTP relay, API and webhooks on the same plan. Unused sends do not roll over. Free emails carry a "Sent with Brevo" mark |
| Resend | 3,000/month, max 100/day, 1 verified domain | A Supabase integration configures SMTP automatically. Sending pauses at the cap, with no surprise billing |
| Mailtrap | 4,000/month, 150/day, 1 sending domain | 3-day log retention on the free tier |

**Sources:** Brevo help centre "What are the limits of the Free plan?" (help.brevo.com/hc/en-us/articles/208580669); brevo.com free SMTP page; resend.com/docs/knowledge-base/what-is-resend-pricing; Resend–Supabase guide (resend.com/docs/knowledge-base/getting-started-with-resend-and-supabase); mailtrap.io pricing comparison.

## Fit for GISMATE

- Auth email volume for a private beta (15 testers) and early public beta is far below 100/day, so any of the three works.
- Brevo's 300/day leaves the most headroom for confirmation and resend spikes.
- The "Sent with Brevo" mark on the free tier is acceptable for beta. Removing it is a paid add-on, so decide before GA.

## Blocker: sender domain (owner decision)

All three require a domain whose DNS GISMATE controls, for SPF and DKIM; DMARC is strongly advised.

- No GISMATE domain is owned, and purchases are not authorised.
- `scrolllibrary.org` and `scrolllibrary.app` belong to another product, and using them needs Stanley's explicit approval. They also renew on 20 Dec.
- A sender on a domain you don't control would fail SPF/DKIM alignment and is not acceptable for authentication mail.

**Decision needed from Stanley**, one of:
1. **(a)** Approve buying a GISMATE domain. This is outside the €0 limit.
2. **(b)** Approve a dedicated subdomain of a domain you own, for example `mail.<domain>`, with a clearly GISMATE-branded sender.
3. **(c)** Stay on Supabase's built-in mailer for internal testing only. It cannot support beta.

## Once a domain is approved (no further cost)

1. Stanley creates the Brevo account and adds the domain.
2. Publish SPF, DKIM and DMARC records, then verify them in Brevo.
3. In Supabase → Auth → SMTP, enter host `smtp-relay.brevo.com`, port 587 (STARTTLS) or 465 (TLS), and the SMTP key. **Stanley types the key in the dashboard; it never goes in chat or the repository.**
4. Set the Auth rate limits for email sends.
5. Run the acceptance matrix in `GISMATE_AUTHENTICATION_ACCEPTANCE` (confirmation, recovery, resend, 8-digit codes, expiry and replay, enumeration resistance, native callback) with real mailboxes. Record each as *live staging, real email*.
