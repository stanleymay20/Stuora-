# Staging package: conversation eligibility (F-01) and confirmed deletion outcomes

**Prepared, not deployed.** Staging `uptjcspizukpjcoayhtn` only. ChatGPT recommends both; **Stanley's explicit approval is required for each.** The two parts are independent.

## A. Migration `20261220010000_conversation_owner_eligibility`

| | |
|---|---|
| Before | Backup proof reviewed; `exposed-schema-probe.mjs` with `STAGING_PHASE=before` passed; steps 1 to 5 of `docs/ga/STAGING_DEPLOYMENT_PLAN.md` done and the probe passed again |
| Read-only check | `select md5(prosrc) from pg_proc where oid='private.start_listing_conversation_impl(uuid)'::regprocedure` gives `9dd372a2a6c01583ff175b6c973522d9` (confirmed on 20 December). The migration checks this itself and stops otherwise |
| Apply | This file by name, never the whole folder |
| After | Body changed, grants unchanged; start a conversation between two QA accounts; a closed listing answers "Listing unavailable for messaging" |
| Rollback | `supabase/rollback/20261220010000_conversation_owner_eligibility.down.sql`, any time; no data change; F-01 is then open again |

Email confirmation under concurrency (`tests/concurrency/conversation-eligibility-sessions.sh`, E7 to E9): once a withdrawal is committed, no conversation can start; while it is being written, the conversation counts as earlier and nothing blocks or fails; a confirmation that is being written does not count until it is committed. The sign-in row is deliberately **not locked**: that would let a message wait on, or hold up, a sign-in. GISMATE itself never withdraws a confirmation.

## B. Function `delete-account`

| | Content |
|---|---|
| `baseline/` | Live **v17**, all four files read back on 20 December and identical. (Earlier notes said v16; that was out of date.) |
| `patched/` | `supabase/functions/delete-account` of the reviewed candidate. Only `core.ts` and `index.ts` differ |

Change: if Auth gives no answer to the deletion, the function now asks whether the account still exists. Gone: success. Still there: the same error as before. Nobody can tell: new code `ACCOUNT_UNCONFIRMED` with `accountDeleted: null`. No migration, secret or setting changes. The new app also works with v17.

1. Read v17 back; all four hashes must equal `baseline` in `MANIFEST.tsv`, otherwise stop.
2. Deploy `patched/` with `verify_jwt=true`, entry `delete-account/index.ts`, import map `deno.json`. Read back and compare.
3. 401 without a token; 401 `REAUTH_REQUIRED` with `reason: wrong` for a QA account with a wrong password.
4. Live acceptance below.

Rollback: deploy `baseline/`, read back, compare. Accounts already deleted stay deleted.

## C. Real deletion acceptance (synthetic accounts only)

`tests/staging/phase3-acceptance.spec.ts`, run with `scripts/acceptance/run-staging.sh <run>`:

- **DATA-3-lost:** member C deletes the account through the form. The request really reaches the server; the answer is thrown away before the app sees it. The app must find out by itself and say the account is deleted.
- **DATA-3-shared:** the device also holds data of member B. After C's deletion C's entries and session are gone and B's are untouched; B then signs in on that device and is B.
- **DATA-3:** the other accounts delete themselves normally; afterwards sign-in is refused for every account.

`ACCOUNT_UNCONFIRMED` needs an Auth outage at the right moment, so it cannot be produced honestly on staging. It stays covered by unit and browser tests with simulated answers.

**Status: written and type-checked, never run live.** It needs network access to the two staging hosts and the approved QA accounts.
