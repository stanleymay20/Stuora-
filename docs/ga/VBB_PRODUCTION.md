# VBB production access (2026-12-19)

**Status:** test access only. Not applied for. Form: https://unternehmen.vbb.de/digitale-services/api/zugang-produktivsystem/

VBB's page says to apply once the application runs stably and is about to be used in production. GISMATE is not there yet. Apply when #96 is deployed on staging and the journey tests pass there.

## Draft answers (owner to check and submit)

| Field | Draft |
|---|---|
| Name / Firma * | Owner's legal name, the same as in the Imprint |
| E-Mail * | A monitored address |
| Aktuelle ID | The test ID. Enter it in the form only, never in chat or the repository |
| Datenstand * | Unclear what VBB expects. Suggested: live timetable through the API; no local copy of timetable data |
| Ausfallzeiten * | GISMATE tolerates outages: it shows a notice and links to the official VBB planner |
| Anfragevolumen * | Estimate, not measured: 15 beta testers × 4 searches a day × at most 3 calls = up to 180 calls a day. Hard ceiling: 120 searches a minute for the whole platform, shared with events and city lookups |
| Datenquelle * | VBB is credited beside every result and in the Imprint |

Ask api@vbb.de what "Datenstand" and "Datenquelle" should contain, and whether a numeric limit applies; the page states none.

## Readiness

| Requirement | State |
|---|---|
| Key only on the server, never logged or returned | Done, tested |
| Only VBB's two documented addresses accepted | Done, tested |
| 10 searches a minute, 200 a day per member; 120 a minute overall | Done |
| Caching | **Never worked** (database refused the writes). Fixed in #96, needs a staging migration |
| Stop calling after a refused key, 429 or outage | New in #96 |
| Outage shows the official planner link | Done, tested in the browser with mocked answers |
| Attribution | Results: done. Imprint: #96 |
| German and English | Interface done. VBB is asked for English text only |
| Switching to production | Set `VBB_ACCESS_ID` and `VBB_API_BASE` as secrets; no code change. The test-system notice disappears by itself |

Open: typed start and destination addresses go to VBB; the privacy notice says so but is an unreviewed draft.
