# Owner-dependent launch requirements (2026-12-19)

Nothing in this file has been applied. Staging was read only.

## 1. Staging schema is behind the code

`20261212121000_ticketmaster_budget` and `20261213190000_ai_provider_budget` are in the repository but not on `stuora-staging`. Deploying the current functions first would:

- make Ticketmaster requests fail, because `take_ticketmaster_slot` is missing;
- silently turn off the AI providers, because `reserve_ai_provider_call` is missing and the assistant falls back to keyword search.

**Order:** both migrations, then `external-data` and `stuora-assistant`. Needs owner approval. Rollback: **remove `VBB_ACCESS_ID` and confirm VBB is off** (v31 has no VBB limit), then redeploy the current versions (v31, v23), then run the down scripts. Steps: `docs/ga/STAGING_DEPLOYMENT_PLAN.md`.

## 2. Staging permission audit (read only)

- No function in `public` is executable by `anon`; no public storage bucket; no disabled trigger.
- Every `SECURITY DEFINER` function in `public` and `private` pins `search_path`; every one callable by signed-in users references an identity or role check. This is a pattern check, not proof that each check is correct.
- `anon` has SELECT grants on 9 tables; only `student_benefits` has a policy naming `anon`. Revoking the other grants would be optional hardening.
- Four `private` tables have no RLS (`activity_reviews`, `geo_datasets`, `geo_places`, `geo_place_names`); neither `anon` nor `authenticated` has a grant on any `private` table.
- Leaked-password protection is off in Auth.

## 3. Email from a subdomain of stanleyoseiwusu.com: feasible

Public DNS on 2026-12-19: Namecheap nameservers; MX and SPF serve Namecheap email forwarding; no DMARC record.

Proposed sending domain: `gismate.stanleyoseiwusu.com`, sender `no-reply@gismate.stanleyoseiwusu.com`, provider Brevo Free.

| Host | Type | Value |
|---|---|---|
| `gismate` | TXT | Brevo code, shown by Brevo after the domain is added |
| Shown by Brevo | TXT or 2 CNAME | DKIM, shown by Brevo |
| `_dmarc.gismate` | TXT | `v=DMARC1; p=none; rua=mailto:<address you choose>` |

The root MX and SPF records stay unchanged, so existing forwarding is not affected. Exact values exist only after the owner creates the Brevo account. Trade-off: recipients see a personal domain, and moving to a GISMATE domain later means repeating this setup.

## 4. Staging acceptance

Not run. This workspace cannot reach `uptjcspizukpjcoayhtn.supabase.co` or `qa-employer-e04.gismate-staging.pages.dev`. No QA account was created.

## 5. Stores, legal, production

- Google Play: developer identity verified (Feb 2026) and trader status declared (Nov 2026), from account emails. Console setup was not inspected.
- Apple: no membership email found in the connected mailbox. Status unknown; check the Apple account before buying anything.
- Legal: the texts remain drafts until a qualified person approves them. Operator details are still placeholders and block production exports.
- Production: untouched.
