# gismate.de: domain setup evidence (23 Dec 2026)

Status words: DONE = seen working today; WAITING = depends on something outside this record. No purchase was made and
nothing was changed in the staging or production application.

| # | Step | Status | Evidence |
|---|---|---|---|
| 0a | Export of the old zone | DONE | One record: apex A 46.38.243.234, TTL 3600. Public DNS (08:22 UTC) and netcup CloudDNS agree. No MX, TXT, CAA, AAAA, www. |
| 0b | DNSSEC/DS before the switch | DONE | netcup shows DNSSEC "Disabled"; the .de zone answers a DS query with no record. |
| 0c | Nameserver switch at netcup | DONE | Set `cloudflare-gismate` = jim.ns.cloudflare.com, tori.ns.cloudflare.com, saved about 08:33 UTC. |
| 1 | Delegation | DONE at 1.1.1.1, WAITING at Google | 08:50 UTC: Cloudflare resolver returns NS jim, tori. dns.google still returns the five netcup NS and no MX. The old delegation may stay cached for up to 24 h (until about 24 Dec 08:35 UTC). The A record is the same on both sides. |
| 1b | Cloudflare zone status | DONE | Active ("Your domain is now protected by Cloudflare"), seen before 08:50 UTC; Free plan. |
| 2 | gismate.de and www on `gismate-site` | WAITING | Owner decision 23 Dec: only once the Impressum is complete. |
| 3 | Parking record | KEPT | Apex A 46.38.243.234 (netcup parking) stays until step 2. |
| 4 | HTTPS and www redirect | WAITING | After step 2. |
| 5 | Email Routing | RECORDS DONE, DELIVERY WAITING | At 1.1.1.1: MX route1/2/3.mx.cloudflare.net (26/89/71), one SPF record `v=spf1 include:_spf.mx.cloudflare.net ~all`, DKIM `cf2024-1._domainkey`, DMARC `p=none`. Four rules active, catch-all off. No test mail sent yet: Google would still deliver to the old A record. |
| 6 | DNSSEC | SIGNED, NOT CHAINED | Cloudflare signs the zone: DNSKEY 257 3 13 (key tag 2371) and 256 3 13 are published. No DS at .de. The key is entered at netcup only after the old NS records have expired; a DS published earlier would make validating resolvers that still use the netcup servers fail. |
| 7 | Brevo | WAITING | No account yet. |
| 8 | Impressum and privacy notice | WAITING | Owner decision 23 Dec: operator Stanley Osei-Wusu; no private address or personal phone number; a business address is still to be chosen; legal review. |
| 9 | Exposure check of gismate-site.pages.dev | DONE | `/.git/config`, `/.env`, `/src/content.mjs`, `/operator.example.json` return 404. `/de/` and `/privacy/`: no match for Supabase, staging, Vercel, key or synthetic-data patterns; only same-origin files load. `/de/impressum/`: no scripts, forms or cookies. A build of the same source has no script, form or iframe. Repeat on gismate.de after step 2. |

## Rollback

netcup CCP > Domains > gismate.de > Nameserver > "Use netcup nameservers" > Save. If a DNSSEC key has been entered at
netcup by then, remove it first and wait until the DS has expired; otherwise validating resolvers will fail.

## Update, 23 Dec 09:56 UTC to 24 Dec 09:15 UTC

| # | Step | Status | Evidence |
|---|---|---|---|
| 1 | Delegation | DONE | 24 Dec: Google and AliDNS return only jim/tori.ns.cloudflare.com, more than 24 h after the switch. |
| 5 | Email Routing | ROUTING DONE, INBOX NOT SEEN | 23 Dec 08:56 UTC: one real message to each of hello@, support@, privacy@, dmarc@; Cloudflare logged all four "Forwarded". SPF, DKIM, DMARC and ARC "pass" on the one opened (hello@). Gmail hides self-sent copies, so arrival in the inbox still needs a message from another account. |
| 6 | DNSSEC | READY, WAITING FOR netcup | Zone signed (DNSKEY 257 3 13, key tag 2371, checked by calculation). No DS at .de yet. |

Steps 2, 3, 4, 7 and 8 are unchanged.
