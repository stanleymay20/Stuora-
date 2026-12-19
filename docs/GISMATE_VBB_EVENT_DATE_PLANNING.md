# Event-date-aware VBB journey planning: investigation (2026-12-13)

**Question (Stanley, 17:26):** can a student plan the journey to an event for the event's date and time, not only the next departures?

**Answer:** yes, with a small server change and a client change. Both need review. The server part needs a separately approved redeploy of `external-data`, which is tier 1, currently v31.

## What exists today

| Layer | State | Evidence |
|---|---|---|
| VBB adapter | **Already supports a time:** `planTrips(from, to, fetcher, when?)` sends `date` and `time` in Berlin wall-clock time to the HAFAS `trip` service | `supabase/functions/external-data/transit.ts` (`planTrips`) |
| Journey orchestration | Always passes `now`; the trip cache key is an HMAC over environment, both station numbers and the current minute (60 s TTL); typed text is never stored | `transit.ts` (`planJourney` → `t.planTrips(…, now)`) |
| Request contract | `{ action: "journey", from, to }`, with no time field | `external-data/index.ts`, `src/backend/externalData.ts` (`planJourney`) |
| UI (PR #67) | Planner inside event details says "next departures, not the event date" | `src/community/ProviderDetails.tsx` |

## Proposed design

1. **Request:** add optional `at` (ISO 8601 with offset) and `arriveBy` (boolean) to the `journey` action. With no `at`, behaviour is unchanged.
2. **Validation (server):**
   - `at` must parse, lie in the future, and be within 60 days. VBB's timetable period limits how far ahead HAFAS answers; see risk 1.
   - Reject anything else with 400 `WHEN`, a fixed message.
3. **VBB call:** pass `date` and `time` for `at`. For `arriveBy`, request an arrival-time search. HAFAS ReST names this `searchForArrival=1` on `trip`; confirm the exact parameter in VBB's API documentation before implementing.
4. **Cache:**
   - With `at`, the trip key becomes `environment|from|to|at|arriveBy`.
   - TTL: 10 minutes for journeys more than a day ahead (timetables rarely change intraday); 60 s otherwise.
   - Place resolution caching is unchanged.
5. **Quota:** unchanged. One journey request costs one admission, as now.
6. **Privacy:**
   - The event time is sent to VBB together with start and destination, which already go there.
   - The privacy notice needs one clause: "and, if you choose, the date and time you want to travel".
   - Nothing is stored against the account.
7. **UI (event details):**
   - Default: "Arrive by" 30 minutes before the event starts, editable (date and time fields), with a "Leave now" option.
   - Results show the date when it isn't today; the existing `Trip` component already prints it.
   - Keep the test-system notice.
8. **Tests:**
   - Server: `at` and `arriveBy` mapped to Berlin `date`/`time` across both DST changes (the `berlinIso` helper already covers the offsets); past or far-future `at` refused; cache keys separated; no `at` gives byte-identical behaviour to today.
   - Client: a mocked `journey` request carries `at` = event start − 30 min with `arriveBy: true`; editing the time changes it; axe on the planner.

## Risks

1. **Timetable horizon.** VBB/HAFAS only answers within the loaded timetable period. The annual timetable change is mid-December, so events after it may get `no_connection` until the new period is loaded. The UI must say "No timetable published yet for that date", not "no connection". This needs a distinct status, which requires checking HAFAS's error codes against the VBB test system.
2. **Test system.** GISMATE has VBB **test** access only; production permission is outstanding (evidence register row 14). Test timetables may differ, and the existing notice covers this.
3. **Event times are the provider's.** Ticketmaster's start time can be wrong or change. The UI should show "Event starts 20:00 (Ticketmaster)" next to the arrive-by time.
4. **Scope.** VBB covers Berlin and Brandenburg only. Events elsewhere keep the external link (PR #67 already says this).

## Effort and approvals

- **Code:**
  - server: ~40 lines plus tests;
  - client: ~60 lines plus tests;
  - privacy text: one clause.
- **Approvals:**
  - merge (with PR #67);
  - `external-data` redeploy to staging with the usual checksum and read-back process;
  - no migration and no new provider.
- **Cost:** €0.
