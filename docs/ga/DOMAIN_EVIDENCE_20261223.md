# gismate.de: domain setup evidence (23 Dec 2026)

Status words: DONE = seen working today; WAITING = depends on something outside this record. No purchase was made and
nothing was changed in the staging or production application.

| # | Step | Status | Evidence |
|---|---|---|---|
| 0a | Export of the old zone | DONE | One record: apex A 46.38.243.234, TTL 3600. Public DNS (08:22 UTC) and netcup CloudDNS agree. No MX, TXT, CAA, AAAA, www. |
| 0b | DNSSEC/DS before the switch | DONE | netcup shows DNSSEC "Disabled"; the .de zone answers a DS query with no record. |
| 0c | Nameserver switch at netcup | DONE | Set `cloudflare-gismate` = jim.ns.cloudflare.com, tori.ns.cloudflare.com, saved about 08:33 UTC. |
| 1 | Delegation | DONE at 1.1.1.1 | 08:39 UTC: NS = jim, tori; SOA from jim.ns.cloudflare.com; A unchanged; `_dmarc` answers. Resolvers holding the old NS set (seen at dns.google, up to 6 h) still answer from netcup with the same A record. |
| 1b | Cloudflare zone status | WAITING | "Pending"; check requested about 08:44 UTC. |
| 2 | gismate.de and www on `gismate-site` | WAITING | Owner decision 23 Dec: only once the Impressum is complete. |
| 3 | Parking record | KEPT | Apex A 46.38.243.234 (netcup parking) stays until step 2. |
| 4 | HTTPS and www redirect | WAITING | After step 2. |
| 5 | Email Routing | WAITING | Four forwarding rules exist; Cloudflare adds the MX/SPF/DKIM records only on an active zone. No delivery test yet. |
| 6 | DNSSEC | WAITING | After the zone is active: enable at Cloudflare, enter the DNSKEY (257, algorithm 13) at netcup, then check the DS at .de and the AD flag. |
| 7 | Brevo | WAITING | No account yet. |
| 8 | Impressum and privacy notice | WAITING | Owner decision 23 Dec: operator Stanley Osei-Wusu; no private address or personal phone number; a business address is still to be chosen; legal review. |
| 9 | Exposure check of gismate-site.pages.dev | DONE | `/.git/config`, `/.env`, `/src/content.mjs`, `/operator.example.json` return 404. `/de/` and `/privacy/`: no match for Supabase, staging, Vercel, key or synthetic-data patterns; only same-origin files load. `/de/impressum/`: no scripts, forms or cookies. A build of the same source has no script, form or iframe. Repeat on gismate.de after step 2. |

## Rollback

netcup CCP > Domains > gismate.de > Nameserver > "Use netcup nameservers" > Save. If a DNSSEC key has been entered at
netcup by then, remove it first and wait until the DS has expired; otherwise validating resolvers will fail.
