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
| Caching | **Never worked** (database refused the writes). Fixed in #96, needs a staging migration. Stops for a week, stop-to-stop connections for a minute |
| Typed addresses | Never stored, enforced by the database (#96). They are sent to VBB to answer the search |
| Identical searches at once | One request per server instance (#96) |
| Stop calling after a refused key, rate limit or repeated outage | New in #96 |
| Outage shows the official planner link | Done, tested in the browser with mocked answers |
| Attribution | Results: done. Imprint: #96 |
| German and English | Interface done. VBB is asked for English text only |
| Switching to production | Set `VBB_ACCESS_ID` and `VBB_API_BASE` as secrets; no code change. The test-system notice disappears by itself |

Open: typed start and destination addresses go to VBB; the privacy notice says so but is an unreviewed draft.
