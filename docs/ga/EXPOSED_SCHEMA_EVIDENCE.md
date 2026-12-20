# Can a client list suspended or unconfirmed accounts? (#97, review points 1 and 2)

Status 19 December 2026: **not yet proven against the live API.** The database side was checked read-only on staging today; the HTTP check is ready to run.

| Fact on staging | Result | What it proves |
|---|---|---|
| `anon` may use schema `private` | no | signed-out clients cannot reach these functions even if the schema were served |
| `public` functions `anon` may execute | none | no signed-out wrapper |
| `pg_graphql` | not installed | no GraphQL schema to query |
| Views in `public` | none | no view that leaks identifiers |
| `pgrst.*` settings on database roles | none | the served schemas are set outside the database and **cannot be read with SQL** |
| `authenticated` may use `private` and run 13 functions there | yes, needed by the access rules | **signed-in clients are kept out only by the API not serving `private`** |
| Supabase security advisor | flags 37 `public` functions, none in `private` | weak evidence: the rule assumes `public` when it is not told the served schemas |

The last point decides it. After #97, `private.suspended_user_ids()` would list accounts to any signed-in member if someone added `private` to the served schemas. The setting is therefore a security control: check it before the migration, after it, and after any change to the API settings.

## The gate (accepted by the reviewer, 19 December)

Do not apply `20261219060000_fast_visibility_rules` before all three are recorded:

1. **Live probe `PASS`:** `scripts/acceptance/exposed-schema-probe.mjs`, with an approved synthetic member and `STAGING_PHASE=before`. It stops at the first identity or privilege failure and sends nothing at all without valid evidence.
2. **Database evidence** from `scripts/acceptance/exposed-schema-db.sql`, at most 24 hours old; the probe reads it.
3. **By eye:** Supabase dashboard, `stuora-staging`, API settings: "Exposed schemas" does not contain `private`.

Repeat 1 and 2 with `STAGING_PHASE=after` after the migration (16 member functions instead of 13), and after any change to the API settings.

| What the probe needs | How it is proven |
|---|---|
| It really is the approved member | token claims, the sign-in service and the database must all name the id from the QA manifest; the address must be a synthetic one; it must not be a moderator or administrator |
| Closed schemas | the API's own `PGRST106` refusal, and its own list of served schemas |
| Restricted functions | all 16 member-executable functions in `private`, each with its real arguments; the same names must not exist in `public` |
| GraphQL | data of any kind fails. Only Supabase's exact "not enabled" answer counts, together with the missing extension and placeholder function in the database. Other errors, or introspection being off, are inconclusive |

## Can a served function be used instead?

`tests/account-enumeration.test.mjs` (real migrations, local database) reads all served functions from the catalogue. It calls each one that takes an id for a normal, a suspended, an unconfirmed and a missing account.

- **No function gives a restricted account an answer of its own**, and none returns a restricted account's id.
- Eight cases show that something *exists* to a member who already has its id, for example when reporting it. They do not show its state, and random ids cannot be guessed.
- **F-01, informational:** if an account ever lost its email confirmation, its active listings would be hidden, yet still accept a first message. Someone holding the listing id could notice. Suspension is not affected: it closes the listings. No way to lose a confirmation is known. Suggested fix, with the next database change: add `private.is_eligible_listing_owner(l.owner_id)` to the lookup in `start_listing_conversation_impl`. **No migration was added**; the five approved ones stay as they are.
