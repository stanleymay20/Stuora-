# VBB production access (2026-12-19)

**Status:** test access only. Not applied for. **Text to paste: [VBB_APPLICATION_DE](VBB_APPLICATION_DE.md).** Cache secret: `VBB_CACHE_SECRET.md` (#105). Form: https://unternehmen.vbb.de/digitale-services/api/zugang-produktivsystem/

VBB confirmed by email on 15 December: use the form, which also accepts the rules; name VBB as data source in a suitable place, with no fixed wording; **free of charge for this project**. The page says to apply once the application runs stably. Recommended: submit after #96 is on staging and the journey tests pass there.

## Draft answers (owner to check and submit)

| Field | Draft |
|---|---|
| Name / Firma * | Owner's legal name, the same as in the Imprint |
| E-Mail * | A monitored address |
| Aktuelle ID | The test ID from VBB's email of 11 December. Copy it into the form yourself; never into chat or the repository |
| Datenstand * | Unclear what VBB expects. Suggested: live timetable through the API; no local copy of timetable data |
| Ausfallzeiten * | GISMATE tolerates outages: it shows a notice and links to the official VBB planner |
| Anfragevolumen * | Estimate, not measured: 15 beta testers × 4 searches a day × at most 3 calls = up to 180 calls a day. Hard ceiling: 120 searches a minute for the whole platform, shared with events and city lookups |
| Datenquelle * | VBB is credited beside every result and in the Imprint |

Two field meanings are still guesses. Question to send to api@vbb.de: *"Welche Angaben erwarten Sie in den Feldern Datenstand und Datenquelle, und gilt ein Abfragelimit?"* VBB's reply did not answer the question about limits.

## Readiness

| Requirement | State |
|---|---|
| Key only on the server, never logged or returned | Done, tested |
| Only VBB's two documented addresses accepted | Done, tested |
| 10 searches a minute, 200 a day per member; 120 a minute overall | Done |
| VBB's own hourly to yearly limits per service | Prepared (`20261220020000_vbb_budget`), needs review and approval |
| Caching | **Never worked** (database refused the writes). Fixed in #96, needs a staging migration. Stops for a week, stop-to-stop connections for a minute |
| Typed addresses | Never stored, enforced by the database (#96). They are sent to VBB to answer the search |
| Identical searches at once | One request per server instance (#96) |
| Stop calling after a refused key, rate limit or repeated outage | New in #96 |
| Outage shows the official planner link | Done, tested in the browser with mocked answers |
| Attribution | Results: done. Imprint: #96 |
| German and English | Interface done. VBB is asked for English text only |
| Switching to production | Set `VBB_ACCESS_ID` and `VBB_API_BASE` as secrets; no code change. The test-system notice disappears by itself |

Open: typed start and destination addresses go to VBB; the privacy notice says so but is an unreviewed draft.

## What VBB's own documentation says (read 20 December 2026)

Source: [OpenDataVBB/hafas-api-doku](https://github.com/OpenDataVBB/hafas-api-doku), interface version 2.53, state of 2 December 2026. VBB calls the limits an initial guideline.

| Service, requests per hour | Our test access | "Public applications" |
|---|---|---|
| Journey (`trip`) | **65** | 600 |
| Stop search (`location.name`) | **65** | 1,200 |

Per day: 12 times the hourly value. So public access means at most **7,200 journeys a day**.

**What VBB has really confirmed** (whole mail thread read again on 20 December; the owner believes access may be unlimited):

| Question | Answer in writing |
|---|---|
| Free of charge? | **Yes**, "für Ihr Projekt kostenfrei" (15 December) |
| Unlimited requests? | **Not confirmed.** We asked for the limits on 12 December; the answer does not mention them. The documentation names limits per access ID |
| Production access? | **Not yet.** Needs the form and acceptance of the rules by the owner |
| Attribution? | VBB named as source in a suitable place; no fixed wording |
| What we have now | The test system `vbb.demo.hafas.cloud` only |

Even if VBB confirms unlimited requests, our own limits stay as protection against runaway loops and abuse; only the numbers would change.

**VBB-01, prepared, not on staging:** migration `20261220020000_vbb_budget` counts every request that really goes to VBB, separately for both services, over rolling hour, day, month (20 x day) and year (10 x month). Used up or unreachable means nothing is sent and the planner link is shown. The ten-minute pause after a refusal stays as a second line.

| | Test system | Production |
|---|---|---|
| Limit we apply per service | 60 an hour, 720 a day, 14,400 a month, 144,000 a year (documented 65 an hour, with a margin) | **Closed**: no row until VBB states the limits of our own ID; they are entered by a small reviewed migration |

Order on staging: migration first, then `external-data`. An `external-data` with this change but without the migration sends nothing to VBB; events, jobs and cities keep working. Until both are there, keep `VBB_ACCESS_ID` unset on staging: the older code has no hourly limit. Going back: VBB off first, see "Going back from the VBB budget" in `STAGING_DEPLOYMENT_PLAN.md`.

**Question to send to api@vbb.de** (owner; do not include the ID in chat or in the repository):

> Guten Tag, wir nutzen derzeit einen Testzugang zur VBB-API für die App GISMATE. Welche Abfragelimits gelten konkret für unsere Access-ID, getrennt nach location.name und trip, pro Stunde, Tag, Monat und Jahr? Werden die Zeiträume kalendarisch oder gleitend gezählt? Welche Limits würden für unseren Produktivzugang gelten? Vielen Dank.

**For staging tests:** no load tests against VBB.

**Corrected in the code after reading it:** stops on journeys usually carry no type, only a number; addresses carry neither. Dates may be missing. Clients must wait at least 10 seconds (we waited 6). Stops are now kept by number instead of VBB's versioned long id. The examples in the documentation are shortened, so staging logs count the real shapes (`vbb_points`, no names).
