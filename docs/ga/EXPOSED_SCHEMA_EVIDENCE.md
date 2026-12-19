# Can a client list suspended or unconfirmed accounts? (#97, review points 1 and 2)

Status 19 December 2026: **not yet proven against the live API.** Database side checked read-only on staging; the HTTP check is ready to run.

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

**Check:** `scripts/acceptance/exposed-schema-probe.mjs` asks the real API, signed out and with a synthetic account, for five closed schemas, five hidden functions, public wrappers of the same names, and GraphQL. Only the API's own refusal (`PGRST106`) counts. No answer is reported as incomplete, never as a pass.

**By eye:** Supabase dashboard, project `stuora-staging`, API settings, "Exposed schemas". It must not contain `private`.

**Gate:** do not apply `20261219060000_fast_visibility_rules` before this check passes.
