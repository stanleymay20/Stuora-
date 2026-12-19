# Brief for legal review (2026-12-19)

**Status: not reviewed by a lawyer.** Written by engineering to save counsel time. It is a list of facts and questions, not legal advice, and it does not claim compliance.

**Service:** GISMATE, a web, iOS and Android platform for student life in Germany: housing and second-hand listings, groups, messages, member events, trips and jobs, optional university verification, optional employer vacancies, optional AI search. Free. Open to anyone aged 16 or over. No payments, advertising or analytics. Independent of any university.

**Texts to review:** `src/legal/LegalPage.tsx` (imprint, privacy, terms, safety, verification, moderation). Background and provider variables: `docs/GISMATE_LEGAL_PACK.md`.

## Where data goes

| Recipient | Data | Active |
|---|---|---|
| Supabase (Frankfurt) | all account data, files | yes |
| Cloudflare Pages | web requests | yes (staging) |
| Groq, Cloudflare AI (USA) | the text of an assistant question, no account data | staging only |
| Ticketmaster | city and search words | staging only |
| VBB | typed start and destination, which can be a home address | test system only |
| OpenStreetMap or komoot | a city name, only if our own list has no match | staging only |
| Brevo | email address and message | planned |

## Questions

1. Language: the product is German and English, but the legal pages shown are **English only**. Is a binding German version required before launch?
2. Minimum age 16 by self-declaration: sufficient, given private messaging and housing contacts with adults?
3. Legal bases as listed in the privacy notice, especially the suspended-account email fingerprint and moderation records.
4. AI questions sent to US providers: are the stated transfer grounds correct for Groq? Is any EU AI Act transparency wording needed beyond the existing "GISMATE Bot" label?
5. Digital Services Act: are the reporting route, statement of reasons, contact point and the claimed small-enterprise exemptions correct?
6. Housing and second-hand offers between private people: what must we say about consumer status and traders?
7. Employer vacancies: any duties under job-placement, equal-treatment or pay-transparency law for a platform that only displays them?
8. The name GISMATE next to GISMA University: is the independence notice enough? See `docs/GISMATE_TRADEMARK_DUE_DILIGENCE.md`.
9. Retention periods, and the record of processing activities.
10. Liability clause and change-of-terms clause for consumers in Germany.

## Missing facts only the owner can supply

Legal name and form, serviceable address, contact and privacy addresses, establishment (it decides the supervisory authority), VAT and register details if any, signed processor agreements. Production builds refuse to start while these are placeholders.

**Changed on 19 December, still draft:** the VBB cache description now says stops, not addresses (#96); VBB credit added to the imprint (#96).
