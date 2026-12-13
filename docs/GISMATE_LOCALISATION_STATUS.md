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

## Update 2026-12-13 (Round 1, branch `review/claude-i18n-core-20261213`, stacked on PR #71)

**Translated:**
- Listings: housing and marketplace browsing, filters, empty, error and loading states, detail, saving, the create/edit form and validation, closing, photo labels.
- Messages: list, conversation, block, closed and left states, composer, errors.
- Groups: list, filters, topics, the create/edit form, detail, discussion, member moderation, shared-file texts produced by the screen itself.
- The report dialog and the audience choice.
- Dates, times and prices follow the app language rather than the browser.

**Rules kept:**
- Group topics are still stored as the server's English values (`Study`, `University`, …); only their display is translated.
- Listings, messages, group names and posts keep their author's language.

**Accessibility fixes found while doing this:**
1. Listing chips were named with raw values (a screen reader said "like_new" while the screen showed "Like new"). They are now named as shown.
2. Group moderation and file buttons put full account and message UUIDs into accessible names. They now name the visible "Student · 1234abcd", or the author as shown.
3. Report buttons were named "Report listing this listing". Full-size buttons now use their visible text; compact ones say "Report" and are named "Report this message" (WCAG 2.5.3).
4. Contrast: the conversation date on the selected thread was `#646B80` on `#EEE9FF`, 4.48:1 (WCAG 1.4.3 needs 4.5:1). It is now `#555C72`, 5.61:1. This also applied in English; the English scans never opened a thread on desktop.

**Tests (mocked backend; local Chrome, desktop and mobile viewports):**
- `tests/web/i18n-core.spec.ts`: 32/32, passed twice in a row.
- Covered: German error, retry, empty and loading states for listings, messages and groups; German validation (listing and group forms) and a language switch on screen; German price (620 € / Monat), date (11.10.2026) and 24-hour time; German report reasons; topics translated while values stay unchanged; accessible names equal the visible labels.
- axe WCAG 2.2 AA in German on: listing list, listing detail, report dialog, create form, conversation list and conversation, group list and group detail, group form.
- 320px reflow in both languages (housing, create-housing, messages, groups): no horizontal scrolling.
- A guard fails any test that shows a raw message key.
- `tests/web/groups.spec.ts` was updated to the new moderation button names.

**Still English (heuristic count 322 → 215 strings in 19 files):**
- App shell `App.tsx` (32), `AdminPanel` (27), `StudentSavingsOverlay` (25), `UniversityVerification` (22), `ModerationQueue` (20), `PeopleDirectory` (16), `StuoraBotOverlay` (12) + `FloatingStuoraBot` (4, "Open GISMATE Bot"), `ArrivalGuide` (11), `EmployerPanel` (10), community feed components (23), `StudentFunding` (5), `ErrorBoundary` (3), `LegalPage` (long texts, lawyer review), `Root` (2), `Brand` (1).
- Messages produced outside the screens and shown as received:
  - the listing-photo pipeline (`listingPhotoUpload.ts`; photos are switched off by a feature flag);
  - group file download and PDF modules (`groupFileSave`, `groupDocumentPick`; group files are on in **staging** builds);
  - Edge Function errors;
  - the 13 auth email templates.

**Next:** the App shell (headings, search, navigation remnants), then the people directory, university verification, savings and the assistant overlay.

## Update 2026-12-13, Round 2 (Claude)

**PRs (all drafts; mocked evidence unless stated):**
- **#75, typed prices:** decimal comma or dot, exact cents, no guessed grouping.
- **#76, deletion failures (client + server, server NOT deployed):** report exactly what is known.
- **This branch (shell, people, verification, savings, assistant), stacked on #75.**

**Translated in this branch:**
- App shell: hero, search chips and labels, category pages and copy, the create menu, the city picker and its errors.
- People directory and university verification (the helper's own messages now carry catalogue keys).
- Savings overlay; amounts and dates follow the app language.
- GISMATE Bot launcher and panel: keyword-search answers are stored as keys, so an answer already on screen follows a language switch.

**Accessibility fixes found on the way (WCAG 2.5.3, label in name):**
- **Desktop bot launcher:** shows "Ask me / SEARCH BETA" but was named "Open GISMATE Bot". The name now contains the visible words.
- **Verification:** "Send code" (named "Send verification code") and "Send request" (named "Send university request"). The visible text now equals the name.
- **City picker:** "Show listings from all cities" was named "Show all cities", and "Save city" was named "Save student city". Both now match.

**Deliberate change (follows the accepted app-language rule):** assistant result prices follow the app language. `bot.spec.ts` is updated with the reason: the English UI shows €590.00 even on a German device.

**Correction to Round 1 (group files):**
- I wrote that group files are "on in staging builds". That was wrong.
- `features.groupFiles` needs `EXPO_PUBLIC_STUORA_ENV=staging` **and** `EXPO_PUBLIC_STUORA_GROUP_FILES=enabled`. No EAS profile in `eas.json` sets the latter (checked at 6f0902a). Photo and PDF uploads need further flags that are also unset.
- On the server, `group-file-intake` has `GROUP_FILE_UPLOADS_COMPILED_IN = false`. Download and cleanup need the `STUORA_GROUP_FILES_ACTIVATION` secret, whose value is not visible to me.
- Web preview builds take their variables from the hosting dashboards, which I cannot see: **unverified**, not assumed.
- **Conclusion:** no reviewed build exposes group-file texts. They stay a lower priority.

**Cross-stack dependency found:**
- German category words in the assistant (for example the German suggestion "Wohnungen in Berlin") need the German search parser from **PR #66**, which is in the other stack (#66 → #70 → #72 → #74).
- On this stack alone, German suggestions get the general guidance answer. The two stacks must ship together.
- Tested in the combined-stack check: see `GISMATE_STACK_CHECK_20261213.md`.

**Tests:**
- `tests/web/i18n-shell.spec.ts` 30/30: German home, search labels, people error and retry, verification, savings error, assistant answer and keyboard send, and city-picker validation.
- axe WCAG 2.2 AA in German on 6 views; a language switch; 320px reflow in DE and EN for home, people, profile and the bot panel.

**Still English (heuristic count 215 → 107 strings in 16 files):**
- Staff: `AdminPanel` (27), `ModerationQueue` (20), `EmployerPanel` (10).
- Students: `ArrivalGuide` (11), community feed components (23), `StudentFunding` (5), `ErrorBoundary` (3), `Root` (2), `LegalPage` (long texts, lawyer review).
- Server text: answers from the AI assistant, Edge Function errors, and the institution-email function's messages.
- The 13 auth emails.

## Update 2026-12-13, Round 2 continued: community, error screen, link notice (branch `review/claude-i18n-community-20261213`, on #77)

**Translated (DE/EN, rendered from catalogue keys so they follow a language switch):**
- `CommunityCatalog`: jobs, events and trips lists and details; loading, error and retry; empty states; filters; workplace mode (Vor Ort / Hybrid / Remote); review notices. Dates now use the app language (German: "14.05.2027, 18:30", always Berlin time) instead of a fixed en-GB format.
- `ActivityActions`: the post form, validation and server errors (stored as keys, so a language switch re-renders them), apply / join / RSVP / leave / close.
- `ErrorBoundary`: it sits outside the language provider because it also catches the provider's failures, so it reads the remembered or device language directly (`initialLanguage()` is now exported).
- `Root`: the email-link notice. The "OK" button is now named "OK, dismiss link message" / "OK, Hinweis zum Link schließen" (WCAG 2.5.3: the visible text is part of the name).

**Bug fixed:** the "verified students only" badge on community entries read `audience` from the stylesheet, so it never appeared. It now uses the entry's own `audience`, and tests assert it shows for `verified_students` entries and not for `members` entries.

**Also fixed on #77 (`e07c582`):** in German, three search fields had the same name as the category browse buttons ("Veranstaltungen durchsuchen"), so two controls shared one name. All five listing search fields are now "In … suchen". A test asserts that no text field shares a browse button's name. This also fixed #77's CI failure in `external-feed.spec.ts`.

**Tests:** `tests/web/i18n-community.spec.ts` covers German jobs, events and trips (labels, date format, badge, error and retry, composer validation, axe WCAG 2.2 AA), the English badge, and 320px reflow on all three pages. It passed 42/42 over three repeats. `external-feed.spec.ts` was updated for German community copy and passes with feeds enabled.

**Still English:** staff screens (`AdminPanel`, `ModerationQueue`, `EmployerPanel`); `ArrivalGuide` and `StudentFunding` (these hold official programme facts, so they need a source-checked translation, not a literal one); `LegalPage` (needs a lawyer); server-side texts; the 13 auth emails. A native-speaker review of all German copy is still recommended before GA.

## Update 2026-12-14, Round 3 (branch `review/claude-i18n-remaining-20261213`, on #78)

**Translated:** `ArrivalGuide` and `StudentFunding` (guidance only: addresses, the GISMA e-mail, URLs, the January 2024 guide, and every amount and deadline are identical in both languages; a test checks 992 €, 400 €, 30. November, 31. Mai and the three-semester rule). Also `AdminPanel`, `ModerationQueue` (report reasons and target kinds are shown as labels, not codes), `EmployerPanel`, the sign-in gate (`StudentCatalogueGate`), `ExternalFeed`, and the journey planner in the arrival guide (it was always English there).
**Fixed English sentences from pure modules** (photo upload and sanitiser, private group files, email-link notice, journey-planner errors, external-data fallback): these are translated where they are displayed, by `translateKnown()`, which looks the English sentence up in the catalogue. User content and server text pass through unchanged. A unit test fails if `employerNotice.ts` gains a sentence without a mapping.
**Auth emails:** all 13 templates are now bilingual (German first, then English, each in its own `lang` section). Supabase sends one template per project whatever the user's language, so this is the only way to reach both languages without per-user metadata. Every Go variable is preserved, and the test checks that both sections use the same set (the one-time code appears once). Subjects are "GISMATE | Deutsch / English". All 13 fit 320px. The offline `--plan` accepts them. **Not installed**; SMTP stays internal-only until a sending domain is approved.
**Legal:** a German **draft** is in `docs/legal/GISMATE_LEGAL_DE_DRAFT.md`, for lawyer review only and not wired into the app. The five feature-dependent privacy paragraphs are not translated yet.
**Source check still owed:** the FES figures could not be re-fetched in this session (usage limit). They are carried over unchanged from the English text, which was checked on 27 Nov 2026, and should be re-checked against fes.de before GA.
**Tests:** `tests/web/i18n-remaining.spec.ts` 12/12 (desktop + mobile): German gate, arrival guide (facts, date validation, axe), funding (figures), admin (validation, server text shown as sent, axe), moderation (labels, outcome, axe), and 320px reflow.
**Still English:** server-side texts (Edge Function errors, assistant answers, moderation notice bodies written by the server, institution-email), `legal/operator.ts` facts, and the legal pages in the app until a lawyer approves the draft. A native-speaker review is still recommended.

## Phase 3 (unchanged)

The multi-user tests and in-app account deletion on staging remain **UNTESTED** (see `GISMATE_PHASE3_RESULTS_p3a1213.md`). The deletion tests here use a mocked backend; they show the German screen's behaviour and the request it sends, not the real deletion path.
