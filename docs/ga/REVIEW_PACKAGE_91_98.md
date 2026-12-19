# Independent review package: #91 to #98 (2026-12-19)

For ChatGPT as independent reviewer. Claude wrote #92 to #98 and does not count as their reviewer. The repository is public, so every commit and run below can be checked directly.

**Please answer per pull request:** approve or request changes, naming the exact commit reviewed. A new commit voids the approval.

**Priority:** #91 to #95 gate the approved staging deployment. #97 changes row security and needs the closest reading.

## Status

| PR | Head commit | Base | Files | CI |
|---|---|---|---|---|
| #91 | `5793a14e5da79cafac5a6b23f27c80ef57107e05` | `qa/employer-e04` | 5 | [8/8 passed](https://github.com/stanleymay20/Stuora-/actions/runs/50433012663) |
| #92 | `6ea9f882d56f6968f6a2168349f88f0e9aacf442` | `qa/gismate-cp1-review-fix-20261219` | 2 | [8/8 passed](https://github.com/stanleymay20/Stuora-/actions/runs/50437958495) |
| #93 | `5ee0faef05e201dffffe485752608f81e8064b94` | `qa/employer-e04` | 60 | [8/8 passed](https://github.com/stanleymay20/Stuora-/actions/runs/50437962380) |
| #94 | `8fe02a18ff9bc62229ef9dfee5d5f9e67181466f` | `qa/gismate-integration-cp2-rebuilt` | 84 | [8/8 passed](https://github.com/stanleymay20/Stuora-/actions/runs/50439590515) |
| #95 | `343dfc20f61a546d68852746da7e26bbde2aca70` | `qa/gismate-integration-cp3-20261219` | 4 | [8/8 passed](https://github.com/stanleymay20/Stuora-/actions/runs/50440135758) |
| #96 | `503d1cf44e788913e94d2f59636645b700f53ac3` | `qa/gismate-integration-cp3-20261219` | 12 | [8/8 passed](https://github.com/stanleymay20/Stuora-/actions/runs/50443512033) |
| #97 | `67c359b38eb630ff376c0b34618c1e12659755f2` | `feature/gismate-vbb-production-readiness` | 5 | [8/8 passed](https://github.com/stanleymay20/Stuora-/actions/runs/50443512337) |
| #98 | `420df806c8f91292e271cf32a65a731e0eee9f30` | `feature/gismate-fast-visibility-rules` | 8 | [7/8, running](https://github.com/stanleymay20/Stuora-/actions/runs/50444584042) |

CI snapshot: 19 Dec 2026 04:51 UTC.

## Order and dependencies

```
qa/employer-e04 (9b2259b)
 ├─ #91 ─ #92
 └─ #93 (contains #91 + #92 + #90) ─ #94 ─ #96 (contains #95) ─ #97 ─ #98
                                        └─ #95
```

Merge #92 into #91, then #91, #93, #94 and #95 into QA in that order, retargeting each base. #90 closes as replaced by #93.
Edge Function deployments need their migrations first. Merging deploys no function or migration. Cloudflare Pages does build previews from the branches.

## What to check

| PR | Claim to test | Security relevance |
|---|---|---|
| #91 | One database snapshot for all backup parts; it aborts if the snapshot fails | Backup integrity. Codex P1 open, see below |
| #92 | Vague words no longer become item searches | None: no change to access or budgets |
| #93 | Contains #90 unchanged, the five corrective files and the `semver` fix | Account and deletion screens change |
| #94 | Equals the earlier tested tip plus #86, #91, #92 | `delete-account` error codes; production export refuses placeholder legal data; offline cache drops query strings |
| #95 | Only wording changes; the access rule is the same | Must not look like a loosened check |
| #96 | Cache and pause work; no key is stored or logged | New migration. Pause could be triggered for everyone by one failed call: is 60 s right? A typed address sits in the trip cache for a minute, and expired rows are only purged by later writes: acceptable? |
| #97 | Nobody sees more or less than before | **High.** Five read policies rewritten |
| #98 | Structure only, no visual change | Low |

**Specific questions for #97**
1. `a_employer_shutdown` now checks only listings of kind `job`. Can a client ever change a listing's kind?
2. Is returning all suspended and unconfirmed-owner ids to the policy acceptable, given the functions are executable by `authenticated` in a schema the API does not expose?
3. Is there a kind of account the eight test readers miss?

## Unresolved findings

| Finding | State |
|---|---|
| Codex P1 on #91: double backslash in `\q` | Disproved by test; [thread](https://github.com/stanleymay20/Stuora-/pull/91#discussion_r4985955955) left open for you to confirm |
| No reviewer has seen #92 to #98 | Codex and Copilot limits reached |
| All commits from #91 on are unsigned | No rule on QA requires signing |
| No backup of staging exists | Blocks deployment, not review |

**Reproduce the P1 check:** `scripts/backup/restore-drill.sh` passes. Change line 63 of `gismate-backup.sh` to two backslashes and it exits 3 with `invalid command \`. Put back the script from `9b2259b` and it fails on `profiles_id_fkey`.

## Changed files

<details><summary>#91 GISMATE QA corrective gate: consistent backups and marketplace item search (5 files)</summary>

```
M	docs/GISMATE_BACKUP_RESTORE.md
M	scripts/backup/gismate-backup.sh
M	scripts/backup/restore-drill.sh
M	supabase/functions/stuora-assistant/budget.test.ts
M	supabase/functions/stuora-assistant/core.ts
```
</details>

<details><summary>#92 Assistant: vague marketplace words are not item keywords (on #91) (2 files)</summary>

```
M	supabase/functions/stuora-assistant/budget.test.ts
M	supabase/functions/stuora-assistant/core.ts
```
</details>

<details><summary>#93 GISMATE GA integration CP2 rebuilt on the corrected baseline (QA only) (60 files)</summary>

```
M	.github/workflows/ci.yml
M	App.tsx
M	docs/GISMATE_BACKUP_RESTORE.md
A	docs/GISMATE_CP2_REBUILD_EVIDENCE_20261219.md
A	docs/GISMATE_GA_BLOCKERS_20261213.md
A	docs/GISMATE_LOCALISATION_STATUS.md
M	playwright.config.ts
M	scripts/backup/gismate-backup.sh
M	scripts/backup/restore-drill.sh
M	src/ArrivalGuide.tsx
M	src/Root.tsx
M	src/StudentSavingsOverlay.tsx
M	src/account/AccountDataControls.tsx
M	src/account/AccountPanel.tsx
M	src/account/AudienceChoice.tsx
M	src/account/AuthProvider.tsx
M	src/account/UniversityVerification.tsx
M	src/account/authCopy.ts
A	src/account/localAccountData.ts
M	src/account/validation.ts
M	src/account/verification.ts
M	src/ai/FloatingStuoraBot.tsx
M	src/ai/StuoraBotOverlay.tsx
M	src/community/ActivityActions.tsx
M	src/community/CommunityCatalog.tsx
M	src/community/ExternalFeed.tsx
A	src/community/ProviderDetails.tsx
M	src/groups/GroupWorkspace.tsx
A	src/i18n/LanguageProvider.tsx
A	src/i18n/LanguageSwitch.tsx
A	src/i18n/messages.ts
M	src/legal/LegalPage.tsx
M	src/listings/ListingWorkspace.tsx
A	src/listings/price.ts
M	src/messages/MessageWorkspace.tsx
M	src/moderation/ReportButton.tsx
M	src/people/PeopleDirectory.tsx
M	src/transit/JourneyPlanner.tsx
M	src/ui/ErrorBoundary.tsx
A	src/ui/modalAnimation.ts
M	supabase/functions/stuora-assistant/budget.test.ts
M	supabase/functions/stuora-assistant/core.ts
A	tests/i18n-catalogue.test.mjs
A	tests/listing-price.test.mjs
A	tests/web/a11y-provider-details.spec.ts
M	tests/web/account.spec.ts
M	tests/web/bot.spec.ts
M	tests/web/discovery.spec.ts
M	tests/web/external-feed.spec.ts
M	tests/web/groups.spec.ts
A	tests/web/i18n-community.spec.ts
A	tests/web/i18n-core.spec.ts
A	tests/web/i18n-shell.spec.ts
A	tests/web/i18n.spec.ts
M	tests/web/listings.spec.ts
A	tests/web/price-input.spec.ts
A	tests/web/stack-check.spec.ts
A	tests/web/storage-de.json
A	tests/web/storage-en.json
M	tests/web/ux-audit.spec.ts
```
</details>

<details><summary>#94 GISMATE GA integration CP3: deletion codes, remaining DE/EN, offline and legal guards (QA only) (84 files)</summary>

```
M	.github/workflows/ci.yml
A	deploy/delete-codes-20261214/MANIFEST.tsv
A	deploy/delete-codes-20261214/PREDEPLOY_20261214.md
A	deploy/delete-codes-20261214/README.md
A	deploy/delete-codes-20261214/baseline/_shared/http.ts
A	deploy/delete-codes-20261214/baseline/delete-account/core.ts
A	deploy/delete-codes-20261214/baseline/delete-account/index.ts
A	deploy/delete-codes-20261214/baseline/deno.json
A	deploy/delete-codes-20261214/change.diff
A	deploy/delete-codes-20261214/core.test.ts
A	deploy/delete-codes-20261214/package-guard.test.mjs
A	deploy/delete-codes-20261214/patched/_shared/http.ts
A	deploy/delete-codes-20261214/patched/delete-account/core.ts
A	deploy/delete-codes-20261214/patched/delete-account/index.ts
A	deploy/delete-codes-20261214/patched/deno.json
M	docs/DEVICE_TEST_SCRIPT.md
M	docs/GISMATE_EVIDENCE_REGISTER.md
M	docs/GISMATE_GA_BLOCKERS_20261213.md
A	docs/GISMATE_GA_REGISTER_R4_20261214.md
A	docs/GISMATE_INTEGRATION_ORDER_20261214.md
M	docs/GISMATE_LOCALISATION_STATUS.md
A	docs/GISMATE_PHASE3_READINESS_20261214.md
A	docs/GISMATE_SOURCE_REGISTER.md
A	docs/legal/GISMATE_LEGAL_DE_DRAFT.md
A	docs/store/GISMATE_DEVICE_ACCEPTANCE_R4.md
A	docs/store/GISMATE_MOBILE_STORE_20261214.md
M	docs/store/GISMATE_STORE_PREP.md
M	package.json
A	scripts/acceptance/preflight.mjs
M	scripts/web-postexport.mjs
M	src/ArrivalGuide.tsx
M	src/Root.tsx
M	src/StudentFunding.tsx
M	src/account/AccountDataControls.tsx
M	src/account/StudentCatalogueGate.tsx
M	src/account/UniversityVerification.tsx
M	src/admin/AdminPanel.tsx
M	src/ai/StuoraBotOverlay.tsx
M	src/backend/externalData.ts
M	src/community/ActivityActions.tsx
M	src/community/EmployerPanel.tsx
M	src/community/ExternalFeed.tsx
M	src/groups/GroupWorkspace.tsx
M	src/i18n/LanguageProvider.tsx
M	src/i18n/messages.ts
M	src/legal/operator.ts
M	src/listings/ListingWorkspace.tsx
M	src/moderation/ModerationQueue.tsx
A	src/moderation/noticeText.ts
M	src/transit/JourneyPlanner.tsx
M	supabase/auth-branding/confirmation.html
M	supabase/auth-branding/email_change.html
M	supabase/auth-branding/email_changed_notification.html
M	supabase/auth-branding/identity_linked_notification.html
M	supabase/auth-branding/identity_unlinked_notification.html
M	supabase/auth-branding/invite.html
M	supabase/auth-branding/magic_link.html
M	supabase/auth-branding/mfa_factor_enrolled_notification.html
M	supabase/auth-branding/mfa_factor_unenrolled_notification.html
M	supabase/auth-branding/password_changed_notification.html
M	supabase/auth-branding/phone_changed_notification.html
M	supabase/auth-branding/reauthentication.html
M	supabase/auth-branding/recovery.html
M	supabase/auth-branding/subjects.json
M	supabase/functions/delete-account/core.test.ts
M	supabase/functions/delete-account/core.ts
M	supabase/functions/delete-account/index.ts
A	tests/acceptance-preflight.test.mjs
M	tests/auth-branding.test.mjs
M	tests/employer-notice.test.mjs
M	tests/i18n-catalogue.test.mjs
M	tests/legal-config.test.mjs
A	tests/notice-text.test.mjs
M	tests/pwa-postexport.test.mjs
M	tests/staging-evidence.test.mjs
M	tests/staging/evidence.ts
M	tests/staging/phase3-acceptance.spec.ts
M	tests/web/bot-ai.spec.ts
A	tests/web/delete-outcomes.spec.ts
M	tests/web/discovery.spec.ts
M	tests/web/external-feed.spec.ts
M	tests/web/i18n-community.spec.ts
A	tests/web/i18n-remaining.spec.ts
M	tests/web/i18n.spec.ts
```
</details>

<details><summary>#95 Access message follows open GISMATE membership (on #94) (4 files)</summary>

```
A	docs/GISMATE_OWNER_DEPENDENCIES_20261219.md
M	supabase/functions/external-data/index.ts
M	supabase/functions/stuora-assistant/index.ts
M	tests/i18n-catalogue.test.mjs
```
</details>

<details><summary>#96 VBB production readiness: working cache, pause after refusals, source credit (QA only) (12 files)</summary>

```
M	.github/workflows/geonames-import.yml
M	.github/workflows/ops-monitor.yml
A	docs/GISMATE_OWNER_DEPENDENCIES_20261219.md
M	src/legal/LegalPage.tsx
M	supabase/functions/external-data/index.ts
M	supabase/functions/external-data/transit.test.ts
M	supabase/functions/external-data/transit.ts
M	supabase/functions/stuora-assistant/index.ts
A	supabase/migrations/20261219050000_vbb_cache.sql
A	supabase/rollback/20261219050000_vbb_cache.down.sql
M	tests/database-gen3.test.mjs
M	tests/i18n-catalogue.test.mjs
```
</details>

<details><summary>#97 Listing search: 26 s to 0.1 s under load, visibility unchanged (QA only) (5 files)</summary>

```
M	package.json
A	supabase/migrations/20261219060000_fast_visibility_rules.sql
A	supabase/rollback/20261219060000_fast_visibility_rules.down.sql
A	tests/load/db-load.sh
A	tests/visibility-rules.test.mjs
```
</details>

<details><summary>#98 Accessible page structure: titles, headings, landmarks, dialogs (QA only) (8 files)</summary>

```
M	App.tsx
M	src/StudentSavingsOverlay.tsx
M	src/ai/StuoraBotOverlay.tsx
M	src/community/ProviderDetails.tsx
M	src/legal/LegalPage.tsx
M	src/messages/MessageWorkspace.tsx
M	src/moderation/ReportButton.tsx
A	tests/web/a11y-structure.spec.ts
```
</details>

## Migration SQL

The first two are approved for staging subject to this review. The last two are **not** approved for any database.

### `supabase/migrations/20261212121000_ticketmaster_budget.sql`

```sql
begin;
-- One deployment per provider key. No user identifiers, search text or keys stored.
create table private.ticketmaster_slots (issued_at timestamptz primary key);
alter table private.ticketmaster_slots enable row level security;
revoke all on private.ticketmaster_slots from public, anon, authenticated;
create function public.take_ticketmaster_slot() returns boolean
language plpgsql security definer set search_path='' as $$
declare stamp timestamptz;
begin
  if not pg_try_advisory_xact_lock(20261212,1210) then return false; end if;
  stamp:=clock_timestamp();
  if exists(select from private.ticketmaster_slots where issued_at>stamp-interval '510 milliseconds') then
    return false;
  end if;
  delete from private.ticketmaster_slots where issued_at<=stamp-interval '24 hours';
  if (select count(*) from private.ticketmaster_slots)>=4500 then return false; end if;
  insert into private.ticketmaster_slots values(stamp);
  return true;
end $$;
revoke all on function public.take_ticketmaster_slot() from public,anon,authenticated;
grant execute on function public.take_ticketmaster_slot() to service_role;
commit;
```

### `supabase/rollback/20261212121000_ticketmaster_budget.down.sql`

```sql
-- Revert the consuming Edge Function first. Keep recent accounting intact.
begin;
drop function public.take_ticketmaster_slot();
do $$ begin
  if exists(select from private.ticketmaster_slots where issued_at>now()-interval '24 hours') then
    raise exception 'Wait for the rolling budget to expire';
  end if;
end $$;
drop table private.ticketmaster_slots;
commit;
```

### `supabase/migrations/20261213190000_ai_provider_budget.sql`

```sql
-- Shared AI provider budget: requests AND tokens, per minute AND per day, across every
-- Edge instance. Groq's free tier can run out of tokens before it runs out of requests,
-- and the per-student quotas (5/min, 40/day) and the 5,000/day platform quota do not
-- bound tokens. stuora-assistant reserves before EVERY provider HTTP attempt (including
-- retries), receives a reservation id, and settles that id once with the provider-reported
-- token count afterwards. If a
-- reservation is refused, or cannot be made, no provider is called: keyword search answers.
--
-- Limits are 90% of the published free tiers (verify against the provider console before
-- enabling; adjust the rows below, not the functions):
--   groq (openai/gpt-oss-20b): 30 req/min, 1,000 req/day, 8,000 tokens/min, 200,000 tokens/day
--   cloudflare (Workers AI, fallback; neuron-based, approximated conservatively)
-- Day windows follow UTC midnight.
begin;

create table private.ai_provider_limits (
  provider text primary key check (provider in ('groq', 'cloudflare')),
  minute_requests integer not null check (minute_requests between 0 and 10000),
  minute_tokens integer not null check (minute_tokens between 0 and 10000000),
  day_requests integer not null check (day_requests between 0 and 1000000),
  day_tokens integer not null check (day_tokens between 0 and 100000000)
);
insert into private.ai_provider_limits values
  ('groq', 27, 7200, 900, 180000),
  ('cloudflare', 20, 20000, 300, 100000);

create table private.ai_provider_budget (
  provider text primary key references private.ai_provider_limits(provider) on delete cascade,
  minute_start timestamptz not null default '-infinity',
  minute_requests integer not null default 0 check (minute_requests >= 0),
  minute_tokens integer not null default 0 check (minute_tokens >= 0),
  day_start timestamptz not null default '-infinity',
  day_requests integer not null default 0 check (day_requests >= 0),
  day_tokens integer not null default 0 check (day_tokens >= 0)
);
alter table private.ai_provider_limits enable row level security;
alter table private.ai_provider_budget enable row level security;
revoke all on private.ai_provider_limits, private.ai_provider_budget from public, anon, authenticated, service_role;

-- One row per reservation: the windows it was charged to, so a settlement adjusts exactly
-- those windows and is applied at most once. No user or request content is stored.
create table private.ai_provider_reservations (
  id uuid primary key default gen_random_uuid(),
  provider text not null references private.ai_provider_limits(provider) on delete cascade,
  tokens integer not null check (tokens between 1 and 20000),
  minute_start timestamptz not null,
  day_start timestamptz not null,
  reserved_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz,
  used_tokens integer check (used_tokens between 0 and 20000),
  check ((settled_at is null) = (used_tokens is null))
);
create index ai_provider_reservations_reserved_at_idx on private.ai_provider_reservations (reserved_at);
alter table private.ai_provider_reservations enable row level security;
revoke all on private.ai_provider_reservations from public, anon, authenticated, service_role;

-- The budget clock. Separate so the session tests can replace it in a disposable test
-- cluster to cross minute and UTC-day boundaries deterministically. Not callable by any API
-- role; the reserve function (owner) calls it.
create function private.ai_budget_now()
returns timestamptz language sql volatile set search_path = '' as $$ select clock_timestamp() $$;
revoke all on function private.ai_budget_now() from public, anon, authenticated, service_role;

-- Reserve one request and p_tokens tokens. Returns the reservation id, or null if refused.
-- Atomic: the budget row is locked, so concurrent reservations can never together exceed
-- a limit. A refusal charges nothing.
create function public.reserve_ai_provider_call(p_provider text, p_tokens integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  l private.ai_provider_limits%rowtype;
  b private.ai_provider_budget%rowtype;
  v_now timestamptz;
  v_minute timestamptz;
  v_day timestamptz;
  v_id uuid;
begin
  select * into l from private.ai_provider_limits where provider = p_provider;
  if not found or p_tokens is null or p_tokens < 1 or p_tokens > 20000 then return null; end if;
  insert into private.ai_provider_budget (provider) values (p_provider) on conflict (provider) do nothing;
  select * into b from private.ai_provider_budget where provider = p_provider for update;
  -- Sample the time only once the row lock is held. A caller that waited for the lock across
  -- a minute or UTC-day boundary would otherwise carry a time from before the wait, see the
  -- window that a later holder already advanced, and reset the counters to its stale window,
  -- erasing that holder's charges.
  v_now := private.ai_budget_now();
  v_minute := date_trunc('minute', v_now);
  v_day := date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC';
  -- Windows only ever move forwards. If the clock reads earlier than the stored window,
  -- the current (later) window is charged, which is the conservative choice.
  if v_minute > b.minute_start then b.minute_start := v_minute; b.minute_requests := 0; b.minute_tokens := 0; end if;
  if v_day > b.day_start then b.day_start := v_day; b.day_requests := 0; b.day_tokens := 0; end if;
  if b.minute_requests + 1 > l.minute_requests or b.minute_tokens + p_tokens > l.minute_tokens
     or b.day_requests + 1 > l.day_requests or b.day_tokens + p_tokens > l.day_tokens then
    update private.ai_provider_budget set minute_start = b.minute_start, minute_requests = b.minute_requests, minute_tokens = b.minute_tokens,
      day_start = b.day_start, day_requests = b.day_requests, day_tokens = b.day_tokens where provider = p_provider;
    return null;
  end if;
  update private.ai_provider_budget set minute_start = b.minute_start, minute_requests = b.minute_requests + 1, minute_tokens = b.minute_tokens + p_tokens,
    day_start = b.day_start, day_requests = b.day_requests + 1, day_tokens = b.day_tokens + p_tokens where provider = p_provider;
  insert into private.ai_provider_reservations (provider, tokens, minute_start, day_start)
    values (p_provider, p_tokens, b.minute_start, b.day_start) returning id into v_id;
  -- Keep the ledger small: reservations older than two days are no longer needed.
  delete from private.ai_provider_reservations where id in (
    select id from private.ai_provider_reservations where reserved_at < v_now - interval '2 days' limit 100);
  return v_id;
end $$;

-- Settle a reservation with the provider-reported token count. Applied at most once:
-- unknown, repeated or concurrent settlements return false and change nothing. The
-- difference (refund or extra charge, never below zero) is applied only to the minute and
-- UTC-day windows the reservation was charged to, and only while that window is still the
-- budget's current one; a delayed settlement never touches a later window. The request
-- itself stays counted.
create function public.settle_ai_provider_call(p_reservation uuid, p_used integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r private.ai_provider_reservations%rowtype; v_delta integer;
begin
  if p_reservation is null or p_used is null or p_used not between 0 and 20000 then return false; end if;
  update private.ai_provider_reservations set settled_at = clock_timestamp(), used_tokens = p_used
   where id = p_reservation and settled_at is null returning * into r;
  if not found then return false; end if;
  v_delta := p_used - r.tokens;
  update private.ai_provider_budget set
    minute_tokens = case when minute_start = r.minute_start then greatest(0, minute_tokens + v_delta) else minute_tokens end,
    day_tokens = case when day_start = r.day_start then greatest(0, day_tokens + v_delta) else day_tokens end
  where provider = r.provider;
  return true;
end $$;

revoke all on function public.reserve_ai_provider_call(text, integer) from public, anon, authenticated;
revoke all on function public.settle_ai_provider_call(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_provider_call(text, integer) to service_role;
grant execute on function public.settle_ai_provider_call(uuid, integer) to service_role;

commit;
```

### `supabase/rollback/20261213190000_ai_provider_budget.down.sql`

```sql
begin;
drop function if exists public.settle_ai_provider_call(uuid, integer);
drop function if exists public.reserve_ai_provider_call(text, integer);
drop function if exists private.ai_budget_now();
drop table if exists private.ai_provider_reservations;
drop table if exists private.ai_provider_budget;
drop table if exists private.ai_provider_limits;
commit;
```

### `supabase/migrations/20261219050000_vbb_cache.sql`

```sql
-- VBB journey answers were never cached: the provider allow-list on private.external_cache
-- predates the VBB planner, so every write failed its CHECK and the Edge Function ignored
-- the error. Adds exactly the three names the planner uses. No data is changed.
-- The table is small and the lock is brief; lock_timeout makes a busy table fail the
-- migration instead of queueing requests behind it.
begin;
set local lock_timeout = '3s';
alter table private.external_cache drop constraint external_cache_provider_check;
alter table private.external_cache add constraint external_cache_provider_check
  check (provider in ('nominatim', 'ticketmaster', 'adzuna', 'bundesagentur', 'vbb-trip', 'vbb-place', 'vbb-pause'));
commit;
```

### `supabase/rollback/20261219050000_vbb_cache.down.sql`

```sql
-- Safe with the function deployed: VBB cache writes fail again and are logged, searches still work.
begin;
set local lock_timeout = '3s';
delete from private.external_cache where provider in ('vbb-trip', 'vbb-place', 'vbb-pause');
alter table private.external_cache drop constraint external_cache_provider_check;
alter table private.external_cache add constraint external_cache_provider_check
  check (provider in ('nominatim', 'ticketmaster', 'adzuna', 'bundesagentur'));
commit;
```

### `supabase/migrations/20261219060000_fast_visibility_rules.sql`

```sql
-- Browsing or searching listings ran three SECURITY DEFINER functions for EVERY listing row:
-- PostgreSQL must finish the row-security rules before it may use filters such as kind, city
-- or title. With 20,000 listings one empty search took seconds (tests/load/db-load.sh).
--
-- Who can see what does not change. Each rule now asks the same question once per query:
--   audience   which audiences can this reader see?        (was: per row)
--   owner      which listing owners are NOT confirmed?     (was: per row; normally none)
--   suspended  which accounts are suspended?               (was: per row)
--   vacancies  the employer-window check runs for jobs only; only jobs can be employer vacancies.
-- tests/visibility-rules.test.mjs compares old and new rules for every kind of reader.
-- The old functions stay: other functions and the rollback use them.
begin;
set local lock_timeout = '3s';

create function private.current_user_audiences() returns public.content_audience[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when private.current_user_is_member() then 'members'::public.content_audience end,
    case when private.current_user_is_verified_student() then 'verified_students'::public.content_audience end], null);
$$;

create function private.suspended_user_ids() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(s.user_id), '{}') from public.account_suspensions s;
$$;

-- Owners of listings whose account fails private.has_confirmed_email. Same conditions on the
-- real columns. is_anonymous is read only where the platform has it (hosted Supabase does).
do $do$
declare v_anonymous text := case when exists (
    select 1 from pg_catalog.pg_attribute where attrelid = 'auth.users'::regclass and attname = 'is_anonymous' and not attisdropped)
  then ' or coalesce(u.is_anonymous, false)' else '' end;
begin
  execute format($f$
    create function private.unconfirmed_listing_owner_ids() returns uuid[]
    language sql stable security definer set search_path = '' as $fn$
      select coalesce(array_agg(u.id), '{}') from auth.users u
       where (u.email_confirmed_at is null or u.email is null or btrim(u.email) = ''%s)
         and exists (select 1 from public.listings l where l.owner_id = u.id);
    $fn$ $f$, v_anonymous);
end $do$;

revoke all on function private.current_user_audiences(), private.suspended_user_ids(), private.unconfirmed_listing_owner_ids()
  from public, anon, authenticated, service_role;
-- Evaluated inside row security on behalf of signed-in readers; the private schema is not exposed by the API.
grant execute on function private.current_user_audiences(), private.suspended_user_ids(), private.unconfirmed_listing_owner_ids()
  to authenticated;

alter policy listings_read_member_catalogue_or_owned on public.listings
  using (owner_id = (select auth.uid())
         or (audience = any ((select private.current_user_audiences())::public.content_audience[])
             and status = 'active'::public.listing_status
             and review_status in ('not_required', 'approved')
             and owner_id <> all ((select private.unconfirmed_listing_owner_ids())::uuid[])));
alter policy a_employer_shutdown on public.listings
  using (owner_id = (select auth.uid()) or kind <> 'job'::public.listing_kind or not private.employer_listing_hidden(id));
alter policy student_groups_browse_members on public.student_groups
  using (owner_id = (select auth.uid()) or audience = any ((select private.current_user_audiences())::public.content_audience[]));
alter policy a_member_only_read on public.profiles
  using (id = (select auth.uid()) or discovery_audience = any ((select private.current_user_audiences())::public.content_audience[]));
alter policy profiles_read_consented_or_self on public.profiles
  using (id = (select auth.uid())
         or (is_discoverable and discoverable_consented_at is not null
             and id <> all ((select private.suspended_user_ids())::uuid[])));
commit;
```

### `supabase/rollback/20261219060000_fast_visibility_rules.down.sql`

```sql
-- Restores the per-row rules exactly. Visibility is the same either way; only speed changes.
begin;
set local lock_timeout = '3s';
alter policy listings_read_member_catalogue_or_owned on public.listings
  using (owner_id = (select auth.uid())
         or ((select private.current_user_can_see(audience))
             and status = 'active'::public.listing_status
             and review_status in ('not_required', 'approved')
             and private.is_eligible_listing_owner(owner_id)));
alter policy a_employer_shutdown on public.listings
  using (owner_id = (select auth.uid()) or not private.employer_listing_hidden(id));
alter policy student_groups_browse_members on public.student_groups
  using (owner_id = (select auth.uid()) or (select private.current_user_can_see(audience)));
alter policy a_member_only_read on public.profiles
  using (id = (select auth.uid()) or (select private.current_user_can_see(discovery_audience)));
alter policy profiles_read_consented_or_self on public.profiles
  using (id = (select auth.uid())
         or (is_discoverable and discoverable_consented_at is not null and not private.is_suspended(id)));
drop function private.current_user_audiences();
drop function private.suspended_user_ids();
drop function private.unconfirmed_listing_owner_ids();
commit;
```

## Review result

| PR | Commit reviewed | Verdict | Findings | Reviewer, date |
|---|---|---|---|---|
| #91 | | | | |
| #92 | | | | |
| #93 | | | | |
| #94 | | | | |
| #95 | | | | |
| #96 | | | | |
| #97 | | | | |
| #98 | | | | |
