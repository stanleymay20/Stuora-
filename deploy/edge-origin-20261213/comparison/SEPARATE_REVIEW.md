# Repository changes NOT in the origin package (separate review required)

The line-level diffs are in `repo-head-vs-live.diff`, and `SUMMARY.tsv` lists every file. None of these changes is live on staging, and none is in `../patched`. Each needs its own review, and approval where noted, before any deployment.

## A. Institution-email SMTP hardening (commit `ddb646f`, 2026-12-12), `institution-email/core.ts` +29/−7

Live is `07ac2767`; the repo has `e4bf22ac`. What the repo adds:

- **Input checks:**
  - Control characters (`\x00–\x1f`, `\x7f`) are rejected in the submitted email.
  - `validSender()`: the `From` mailbox must be a valid address and at most 254 characters, with no control characters, and either bare or written as `Name <mailbox>`.
  - SMTP credentials containing NUL, CR or LF are refused at configuration time.
  - Header encoding re-checks the sender and the recipient length.
- **Stricter SMTP reply parsing:**
  - A multi-line reply must keep the same code throughout.
  - No pipelining: an unexpected extra reply is an error.
  - A zero-byte write is an error, so a stalled write can't loop forever.
- **Capability check:** before authenticating, the relay must advertise `AUTH PLAIN` in its EHLO reply. Otherwise sending fails closed.

**Assessment.** These are hardening changes with no new data flow. They can block delivery with a relay whose EHLO lists `AUTH PLAIN` only after STARTTLS (not applicable on port 465 implicit TLS) or in an unusual format.

**Before deploying:** run `tests/` institution-email coverage in CI, then one real send through the chosen relay to a test mailbox the owner controls. That send is an external email, so it needs approval.

## B. Ticketmaster quota slot (commit `4fa3ad5`), `external-data/index.ts` +1/−1 and `providers.ts` +8/−2

- **Quota:** each Ticketmaster request takes a slot from the `take_ticketmaster_slot` RPC first. Staging **does not have it**: the migration that creates it is not applied, as Codex confirmed. If no slot is available, the request fails as a 429.
- **Stricter response handling:**
  - An empty result is accepted only when `page.totalElements === 0`.
  - A malformed response is now an error, instead of being treated as zero events.

**Deployment order:** first approve and apply `supabase/migrations/20261212121000_ticketmaster_budget.sql` (rehearsal → staging), then deploy both files together. Deploying the code first would break Ticketmaster events.

## C. Listing-photo media limits as bundled in group-file-intake

- **Live** `group-file-intake` bundles older `listing-photo-intake` helpers:
  - input 5 MB;
  - 16 M decoded pixels, 8192 px per side;
  - `releaseGate.ts` with `TRUSTED_MEDIA_WRITES_COMPILED_IN = false`.
- **Repo** (and live `listing-photo-intake` itself): 2 MB, 4,194,304 pixels / 2048 px, gate `true`.
- **Effect today:** group-file-intake is compiled off (`GROUP_FILE_UPLOADS_COMPILED_IN = false`) and only imports `STAGING_API_URL` from `releaseGate.ts`, so there is no runtime effect now.
- **Decision needed:** when group uploads are activated, decide whether group images use the stricter photo limits. That is a product and security decision for that release.

## D. `group-file-download` deployment layout

- **Live** is deployed flat: `index.ts`, `core.ts` and `deno.json` at the root.
- **Repo:** the code lives in `supabase/functions/group-file-download/`.
- **Risk:** a CLI deployment from the repo creates the nested layout. Any future change that imports `../_shared/*` must be deployed with the nested layout and verified.
