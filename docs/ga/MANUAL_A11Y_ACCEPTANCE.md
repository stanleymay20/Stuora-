# Manual accessibility acceptance: keyboard, VoiceOver, NVDA (prepared 22 Dec 2026, not yet run)

Automated axe checks (WCAG 2.2 AA, 19 routes signed out and signed in, desktop and mobile web) pass in CI.
They **cannot** show that a person can actually complete the journeys with a keyboard or a screen reader.
This protocol is the evidence for verdict 9 ("Accessibility and performance") and for the beta gate. It
runs on **staging** (`https://qa-employer-e04.gismate-staging.pages.dev`) with **synthetic QA accounts
only**, in **English and German**. Results are recorded per step as PASS / FAIL / BLOCKED with the
build commit, browser, assistive technology and version, and date. Nothing is counted as passed unless
it was done by a person on that setup.

## Setups (each journey on each setup)

| ID | Device | Browser | Assistive technology |
|---|---|---|---|
| K1 | Windows or macOS laptop | Chrome (current) | Keyboard only, no mouse or trackpad |
| N1 | Windows laptop | Firefox or Chrome (current) | NVDA (current), browse and focus modes |
| V1 | Mac | Safari (current) | VoiceOver, rotor and Tab navigation |
| V2 | iPhone | Safari | VoiceOver, swipe navigation and the rotor |
| Z1 | Any | Chrome | Browser zoom 200 % and 400 % (reflow at 320 CSS px), keyboard |

Android TalkBack is tested with the native app later, not in this web pass.

## Checks that apply on every screen

1. Focus is always visible (contrast at least 3:1 against its background) and never hidden behind the
   header, the Bot launcher or a bottom bar.
2. Tab order follows the visual order; no focus trap except open dialogs; Escape closes dialogs and focus
   returns to the button that opened them.
3. Every control has a name that says what it does in the current language ("Open account", "Konto öffnen").
4. Headings: one main heading per destination; the screen reader's heading list gives a usable outline.
5. Landmarks: header, navigation, main, and footer where present.
6. Status messages (saved, failed, loading) are announced without moving focus; errors are announced
   and placed next to their field.
7. Nothing depends on colour alone, hover or drag.
8. Switching the language updates the page language (screen readers change voice) and every label.
9. Tap targets are at least 44 × 44 px on the phone (checked automatically; confirm by hand on V2).

## Journeys

| # | Journey | Steps | Expected |
|---|---|---|---|
| J1 | First visit and language | Open the start page signed out; move through the navigation; switch EN → DE → EN | Every destination is reachable; the language switch is announced; no lost focus |
| J2 | Sign in and out | Open account, sign in with a synthetic account, sign out | Field labels and errors announced; after sign-in focus lands on a sensible heading |
| J3 | Registration and recovery (after the email gate) | Register a synthetic account; request recovery | Instructions and results announced; the mail links open a page that is usable with the same setup |
| J4 | Browse and search | Explore → Marketplace; search "Fahrrad"; change the city; open a listing; back | Results count or "nothing found" is announced; the detail opens with focus on its title; back returns to the list position |
| J5 | Create a listing | Create a marketplace listing with a price; trigger and fix one validation error; publish | The error is announced at the field; the success notice is announced; the new listing is in "My listings" |
| J6 | Messages | Open the inbox; open a conversation; send a message; receive one (second synthetic account) | Sent and received messages are announced once each; the composer keeps focus |
| J7 | Groups | Open a group; read the discussion; post; list members | Same |
| J8 | Arrival guide | "My first 30 days"; choose city and campus; set a date (one invalid first); mark a task done; undo | The invalid date error is announced; done/undo states are announced |
| J9 | Bot | Open the GISMATE Bot; use a suggestion; ask a question; close with Escape | Answers are announced; Escape returns focus to the Bot button |
| J10 | Account data | Download my data; open "Delete account"; fill nothing and try; cancel | Errors announced; cancel closes the form and returns focus; **no real deletion** in this pass |
| J11 | Legal pages | Privacy, terms, imprint, safety | Readable in reading order; links named; headings outline the page |
| J12 | Staff (synthetic moderator) | Open the moderation queue; open a synthetic report; decide | Decision results announced; the queue updates without losing focus |

## Recording

For each failure: setup, journey and step, what was announced or where focus went, expected behaviour,
the WCAG 2.2 success criterion, and a screenshot or short screen recording without personal data. Each
failure becomes a register finding with a severity: **blocker** (a journey cannot be completed),
**major** (completed only with a workaround), **minor**.

**Pass condition for the controlled beta:** J1-J10 completed on K1, N1 and V2 in both languages with no
blocker; every major either fixed or accepted by the owner in writing. Public GA adds V1 and Z1, and J11-J12.
