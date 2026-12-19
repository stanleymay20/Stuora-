# Screen-reader and device tests: run sheet (19 December 2026)

**Nobody has yet used GISMATE with a real screen reader or run the current code on a phone.** Automated checks (axe, keyboard, page structure) pass, but cannot show whether speech makes sense. Target: WCAG 2.2 level AA. No conformity is claimed.

Use staging, synthetic accounts and test text only. Record device, system version, browser or build, commit, date.

## 1. Web with a screen reader: possible now, about 45 minutes each

| Combination | Start and stop |
|---|---|
| iPhone, VoiceOver, Safari | Settings > Accessibility > VoiceOver. Triple-click the side button |
| Android, TalkBack, Chrome | hold both volume keys for 3 seconds |
| Windows, NVDA (free), Firefox or Chrome | Ctrl+Alt+N; Insert+Q |

Do each with the **screen covered**. Run once in German and once in English.

| # | Task | Pass |
|---|---|---|
| S1 | Open the site, say where you are | page title and one main heading are read; language voice is right |
| S2 | Jump by headings and landmarks | order makes sense; navigation and main area are found |
| S3 | Register | every field has a name; errors are read at once and say what to do |
| S4 | Find a room under €500 in Berlin | filters and number of results are understandable; price is read as a price |
| S5 | Read a listing and message the owner | sending is confirmed by speech |
| S6 | Open and close the Bot | focus moves in, stays in, and returns to the Bot button |
| S7 | Plan a journey | line, time, platform and changes are understood without seeing colours |
| S8 | Report a message, block a person | purpose of both buttons is clear; result is read |
| S9 | Switch DE to EN | voice changes with the text |
| S10 | Delete the account | consequence, password and phrase are understood; a failure is not mistaken for success |

**Fail** means the task cannot be finished without help. "Annoying" is recorded too.

## 2. Without a screen reader

| # | Check | Pass |
|---|---|---|
| V1 | Browser zoom 400 %, 320 px wide | no sideways scrolling, nothing cut off |
| V2 | Largest system text on a phone | buttons still readable and reachable |
| V3 | Reduced motion on | no sliding windows |
| V4 | High contrast or forced colours | buttons and focus visible |
| V5 | Keyboard only | focus always visible; Escape closes windows |

Please include at least one person who uses a screen reader every day, before public launch. Their participation is voluntary; agree any payment first.

## 3. Phones with the app: blocked until new builds exist

Use `docs/store/GISMATE_DEVICE_ACCEPTANCE_R4.md` section 2, plus S1 to S10 in the app.

| Needed first | Who |
|---|---|
| Combined candidate merged into the release branch | review, then owner |
| Apple membership active? Check the Apple account before paying anything | owner |
| Remaining free build quota at Expo | owner |
| Version 0.1.8: iOS build 3, Android versionCode 9 | owner starts the builds |
| One iPhone, one Android phone, two people | owner |
| Google Play: 12 testers opted in for 14 days in a row, before production access | owner recruits |

**Result sheet:** `ID | device | language | pass / fail / blocked | what happened | screenshot without personal data`
