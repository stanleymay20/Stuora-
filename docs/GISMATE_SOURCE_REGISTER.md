# Source-verification register: facts shown to students

Every figure, deadline, address or eligibility rule the app shows must have a row here. **Re-verify by the "next review" date, and before every store or GA release.** If a source changes, update the catalogue (`src/i18n/messages.ts`, DE and EN) and the test that pins the fact.

Verification method: the official page read on the date given (ChatGPT independently on 14 Dec 2026; Claude via fetch on 14 Dec 2026, quoting the page text). "Pinned by" names the test that fails if the app text changes.

## Scholarships and funding (`src/StudentFunding.tsx`)

| Programme / category | Fact shown in the app | Official source | Verified | Next review | Pinned by |
|---|---|---|---|---|---|
| FES Grundförderung für Ausländer:innen (**international** students, bachelor's/master's) | €992 a month; health insurance costs covered | https://www.fes.de/studienfoerderung/stipendium/grundfoerderung-fuer-auslaender-innen | 14 Dec 2026 | 1 Mar 2027 and before each release | `i18n-remaining.spec.ts`, `discovery.spec.ts` |
| same | +€255 a month with a child | same page | 14 Dec 2026 | same | same |
| same | May earn up to **€633 gross a month** | https://www.fes.de/studienfoerderung/faq/finanzielle-foerderung-und-nebenverdienst (section for international holders; no date note there) | 14 Dec 2026 | **2 Jan 2027**: the domestic section says €603 until 31 Dec 2026, so re-check that the international figure is unchanged | same |
| same | Master's: apply before or at the start of the 1st master's semester; by **30 Nov** (winter) or **31 May** (summer) | programme page | 14 Dec 2026 | 1 Mar 2027 | same |
| same | German at **B2 is accepted without a certificate** | programme page | 14 Dec 2026 | 1 Mar 2027 | `discovery.spec.ts` (details line) |
| same | State or state-recognised German university | programme page | 14 Dec 2026 | 1 Mar 2027 | none (text only) |
| same | Master's under 3 semesters: **shown as "confirm with FES"** | Conflict: only the undated English page (https://www.fes.de/studienfoerderung/information-in-english/) excludes "less than 3 semesters, for example 2-semester Master's"; the German programme page has no such rule | 14 Dec 2026 | **Owner/FES question**: ask FES which applies (it matters for GISMA programme lengths) | `i18n-remaining.spec.ts` |
| FES **domestic** (German/Bildungsinländer) Grundförderung | **Not shown.** €300 a month study-cost allowance (Studienkostenpauschale) applies to domestic holders only | FAQ page | 14 Dec 2026 | — | — |
| Erasmus+ traineeship | Through the home university's international office; amount and deadline from the university; a funded GISMA place is **unconfirmed** | https://erasmus-plus.ec.europa.eu/opportunities/opportunities-for-individuals/students/traineeships-abroad-for-students (link in app) | 27 Nov 2026 (**not re-verified this round**) | Before release | none |

### The €400 claim: what happened

On 27 Nov 2026 the FES card said "income above €400 a month is deducted" and "programmes shorter than three semesters are not funded". Both came from FES's **English information page**, which still says exactly that today, has no date, and also gives the older €276 family allowance and "German must be proven". The German pages, which are dated by content and more specific, say €633 gross may be earned, €255 for a child, and B2 without a certificate. The app now uses the German pages, links the English page with the label "older figures; the German page is current", and turns the one rule found only in English into a caution. **€400 is removed** from both languages; a test fails if it returns.

## Arrival guide (`src/ArrivalGuide.tsx`)

| Fact | Source | Verified | Next review |
|---|---|---|---|
| Berlin campus Donaustraße 42, 12043 Berlin; Potsdam campus address | GISMA contact page (linked in app) | 27 Nov 2026 (**not re-verified this round**) | Before release |
| Semester ticket help: potsdam.reception@gisma.com (from GISMA's January 2024 student guide), with the current contact page as fallback | GISMA guide (Jan 2024) and contact page | 27 Nov 2026 | Before release; the mailbox is from a 2024 document |
| City registration links (Berlin, Potsdam) | city service pages (linked) | 27 Nov 2026 | Before release |
| VBB semester-ticket guidance link | vbb.de (English page) | 27 Nov 2026 | Before release |

## Rules

- Never state a figure from memory or from an AI summary alone; quote the official page.
- Where official sources disagree, show the current, dated source and say what to confirm; never pick the more convenient figure silently.
- Domestic-only and international-only programmes are separate rows. Never show one group's figure to the other.
