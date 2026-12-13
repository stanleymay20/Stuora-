# German and English localisation: status (evidence register row 21)

Mandatory public-beta gate. Branch `review/claude-i18n-20261213` (PR #69, not merged). Updated 2026-12-13.

## Verified

| Area | Evidence |
|---|---|
| Foundation (PR #69, `5ad0045`) | Device language sets the default; the *Deutsch \| English* choice is remembered; `<html lang>` follows the language; typed DE/EN catalogues with a CI parity check. Navigation, the Uni · Leben · Karriere & Business sections and the categories are translated. axe WCAG 2.2 AA passes on the German home screen. |
| Authentication (this update) | **Translated:** sign-in, sign-up (age and terms consent), password reset, resend confirmation, the new password after recovery, all validation messages, every provider error code (the provider's English text never reaches the screen), session and sign-in-link errors, and profile editing, discovery consent and sign-out. |
| Account data (this update) | Export and deletion are translated. In German, deletion asks for **MEIN KONTO LÖSCHEN**. Once that matches, the app sends the server's fixed phrase `DELETE MY ACCOUNT`; the server check (phrase plus password) is unchanged. The English phrase typed into the German screen is refused locally, and nothing is sent. |
| Language switch | A message already on screen changes language with the switch: messages are stored as keys and translated at render. |
| Tests | Full local web suite **333 passed, 0 failed** (49 existing skips). Local runs, Chrome, desktop and mobile viewports, on the web export with mocked backend endpoints. `tests/web/i18n.spec.ts`: 14/14. It now covers German sign-in, validation, provider error, sign-up, reset, switching, and deletion including the exact server payload. axe WCAG 2.2 AA passes on the German sign-in form and the German deletion form. Each German account test also fails if a raw message key appears on the page. `tests/i18n-catalogue.test.mjs`: 4/4. Typecheck passes; `test:database` 93/93; secret scan clean. Full web suite and GitHub CI: see the commit and PR checks. |

**Preserved by design:**
- Listings, messages and group posts keep their author's language; nothing user-written is translated.
- English screens are unchanged; the existing English account tests still assert them.

## Outstanding (not yet translated or not yet tested)

The heuristic count finds about **322** visible strings still hard-coded in 24 files. It undercounts messages set in code and the long legal texts.

| Priority | Files (approx. strings) | Note |
|---|---|---|
| 1 Core flows | `ListingWorkspace` (34), `MessageWorkspace` (25), `GroupWorkspace` (39), remaining `App.tsx` (32) | Listing, messaging and group UI text; the content stays untranslated |
| 2 Student value | `StudentSavingsOverlay` (25), `UniversityVerification` (22), `PeopleDirectory` (17), `ArrivalGuide` (11), `StudentFunding` (5), community feeds (15) | |
| 3 Assistant | `StuoraBotOverlay` (12), `FloatingStuoraBot` (4) | Pass criterion 4: the server already answers German questions in German (PR #66 parser); the interface text remains |
| 4 Safety and staff | `ModerationQueue` (20), `ReportButton` (4), `AdminPanel` (27), `EmployerPanel` (10) | Staff screens last |
| 5 Legal | `LegalPage` (long texts) | German versions need **lawyer review** (criterion 6); not machine-translated here |
| Server text | Edge Function error messages (e.g. `delete-account`, assistant) | Shown as received; they are still English. They need language-aware responses (an Edge deployment requires approval). |
| Emails | `supabase/auth-branding/*.html` (13 templates, `lang="en"`) | German templates need a decision on sending by profile language; changing staging Auth settings requires approval |
| Native | iOS and Android | Verified only through the shared code and the web build; no device builds (not approved) |

## Blockers (outside this branch)

1. **Native-speaker review** of all German copy (criterion 7). Requires a person; not done.
2. **Lawyer review** of German legal texts (criterion 6).
3. **Profile-stored language** (follows the user across devices) requires a database migration, which is not approved. The choice is stored on the device for now.
4. **Merges:** PR #69 sits on #68 and #67 and is not merged; none is approved.

## Phase 3 (unchanged)

The multi-user tests and in-app account deletion on staging remain **UNTESTED** (see `GISMATE_PHASE3_RESULTS_p3a1213.md`). The deletion tests here use a mocked backend; they show the German screen's behaviour and the request it sends, not the real deletion path.
