# Brief for legal review (2026-12-19)

**Status: not reviewed by a lawyer.** Written by engineering to save counsel time. It is a list of facts and questions, not legal advice, and it does not claim compliance.

**Service:** GISMATE, a web, iOS and Android platform for student life in Germany: housing and second-hand listings, groups, messages, member events, trips and jobs, optional university verification, optional employer vacancies, optional AI search. Free. Open to anyone aged 16 or over. No payments, advertising or analytics. Independent of any university.

**Texts to review:** `src/legal/LegalPage.tsx` (English) and `src/legal/de.ts` (German: imprint, privacy, terms, safety, verification, moderation). Background and provider variables: `docs/GISMATE_LEGAL_PACK.md`.

## Where data goes

| Recipient | Data | Active |
|---|---|---|
| Supabase (Frankfurt) | all account data, files | yes |
| Cloudflare Pages | web requests | yes (staging) |
| Groq, Cloudflare AI (USA) | the user's question if external classification is needed; may contain personal data typed by the user; no automatically appended account fields or message history | staging only |
| Ticketmaster | city and search words | staging only |
| VBB | typed start and destination, which can be a home address | test system only |
| OpenStreetMap or komoot | a city name, only if our own list has no match | staging only |
| Brevo | email address and message | planned |

## Questions

1. Language: the product is German and English, but both legal-page drafts are implemented in English and German. Confirm semantic equivalence, applicable law and which version controls before launch.
2. Minimum age 16 by self-declaration: sufficient, given private messaging and housing contacts with adults?
3. Legal bases as listed in the privacy notice, especially the suspended-account email fingerprint and moderation records.
4. AI questions sent to US providers: are the stated transfer grounds correct for Groq? Is any EU AI Act transparency wording needed beyond the existing "GISMATE Bot" label? Confirm the warning about personal data voluntarily entered into free-text prompts and whether further input minimisation is needed.
5. Digital Services Act: are the reporting route, statement of reasons, contact point and the claimed small-enterprise exemptions correct?
6. Housing and second-hand offers between private people: what must we say about consumer status and traders?
7. Employer vacancies: any duties under job-placement, equal-treatment or pay-transparency law for a platform that only displays them?
8. The name GISMATE next to GISMA University: is the independence notice enough? See `docs/GISMATE_TRADEMARK_DUE_DILIGENCE.md`.
9. Retention periods, and the record of processing activities.
10. Liability clause and change-of-terms clause for consumers in Germany.
11. Employers: what must we check about a company before showing its vacancies, and what must a vacancy contain?
12. Backups: encrypted copies are to be kept up to 8 weeks, so a deleted account can survive there for that time. The privacy notice does **not** say this yet. Wording?
13. Retention "as long as needed to handle abuse" for reports: is a fixed period required?
14. Accessibility: does the German Accessibility Strengthening Act (BFSG) apply to this free service, and would a small-business exemption hold? Is an accessibility statement needed?
15. Device storage: the arrival plan, funding notes and saved results stay on the device. Are they covered by the "strictly necessary" exception in § 25 TDDDG?
16. Deletion on one device does not clear the same account's entries on other devices. Is the new wording enough?

## Missing facts only the owner can supply

Legal name and form, serviceable address, contact and privacy addresses, establishment (it decides the supervisory authority), VAT and register details if any, signed processor agreements. Production builds refuse to start while these are placeholders.

**Corrected on 19 December:** the privacy notice said device storage held only the sign-in and the city. It also holds the language, arrival plan, funding notes and saved provider results. Text corrected in English and German; the chosen city is now also removed when an account is deleted.

**German draft:** complete for all six pages, including the optional paragraphs. Unreviewed.

**Changed on 19 December, still draft:** the VBB cache description now says stops, not addresses (#96); VBB credit added to the imprint (#96).

**20 December correction:** both app languages and the German draft now distinguish station-only cache reuse from address-containing journey responses, and state that free-text AI questions may contain personal data. Expired VBB cache entries may remain until cleanup. These disclosures remain drafts; counsel must verify actual providers, transfer grounds and retention before public use.
