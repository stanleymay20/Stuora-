# GISMATE legal pack (status 9 Dec 2026)

All texts live in the app (`src/legal/LegalPage.tsx`) and are reachable on web at `/?stuora=<page>` and from the footer on every platform. They are drafts for review by a lawyer; a production build refuses to start until the operator data below is set and `EXPO_PUBLIC_STUORA_LEGAL_REVIEWED=confirmed`.

| Document | Route | Covers |
|---|---|---|
| Impressum | `imprint` | § 5 DDG provider data, contact, register/VAT when applicable, § 18(2) MStV responsible person, independence notice |
| Privacy notice | `privacy` | Controller, purposes and legal bases per data type, university verification, processors (Supabase Frankfurt, web host, email provider, optional AI/feeds/city lookup only when enabled), retention, rights, complaint, **device storage and cookies** (§ 25(2) TDDDG: strictly necessary only, no banner), **data download and account deletion** |
| Terms of use | `terms` | About GISMATE and independence, eligibility (16+, one account, honest student status), content rules, deals between members, moderation, external listings, liability |
| Community guidelines | `safety` | Respect, genuineness, safety, privacy, student-only spaces, reporting, blocking, scams, emergencies |
| University verification policy | `verification` | Optional, code flow, one-year validity, domain policies (students/mixed/staff), requests, responsibilities, revocation, privacy (hash-only codes, 30-day attempt purge, no documents) |
| Moderation and reporting | `moderation` | Reporting in app and by email, human review, pre-review of jobs/trips/events, outcomes, statement of reasons (Art. 17 DSA), disputes, DSA single point of contact (Art. 11/12) |

Sign-up already requires two confirmations: "I am at least 16 years old" and "I accept the terms of use and have read the privacy notice".

## Information only you can supply (never invented)

Set these as build environment values (EAS profile `store-production`, Cloudflare Pages production variables):

| Variable | What | Example form |
|---|---|---|
| `EXPO_PUBLIC_STUORA_OPERATOR_NAME` | Your full legal name, or the company's registered name and legal form | "Max Mustermann" or "GISMATE UG (haftungsbeschränkt)" |
| `EXPO_PUBLIC_STUORA_OPERATOR_ADDRESS` | A postal address where you can be served (published). A residential address is published unless you use a business address service | Street, number, postcode, city, country |
| `EXPO_PUBLIC_STUORA_OPERATOR_EMAIL` | Contact address, read promptly (also the DSA contact point) | `hello@gismate.com` |
| `EXPO_PUBLIC_STUORA_OPERATOR_REPRESENTATIVE` | Person legally representing the operator; for a sole operator, you | Name |
| `EXPO_PUBLIC_STUORA_PRIVACY_CONTACT` | Privacy contact (a DPO is not required at this size unless you appoint one) | `privacy@gismate.com` |
| `EXPO_PUBLIC_STUORA_SUPERVISORY_AUTHORITY` | Authority for your registered seat; for Berlin: "Berliner Beauftragte für Datenschutz und Informationsfreiheit" | Name |
| `EXPO_PUBLIC_STUORA_OPERATOR_REGISTER` | Only if a company exists: register court and number | "Amtsgericht Charlottenburg, HRB …" |
| `EXPO_PUBLIC_STUORA_OPERATOR_VAT_ID` | Only if you have a VAT ID | "DE…" |
| `EXPO_PUBLIC_STUORA_WEB_HOST` | The web host you choose | "Cloudflare, Inc." |
| `EXPO_PUBLIC_STUORA_EMAIL_PROVIDER` | The email provider you choose | "Brevo (Sendinblue SAS, France)" |
| `EXPO_PUBLIC_STUORA_LEGAL_REVIEWED` | Set to `confirmed` only after a lawyer or qualified reviewer has read the texts | `confirmed` |

## Decisions and documents for you or counsel

1. Operating form: individual (Kleingewerbe/freelance registration) or a UG/GmbH. This changes the Impressum, liability and tax position.
2. Processor agreements: accept the DPAs of Supabase, Cloudflare and Brevo in their dashboards (free; done by the account owner).
3. Record of processing activities (Art. 30 GDPR): the privacy notice's tables are the starting point; keep a one-page internal copy.
4. If listings by commercial landlords, employers or shops are allowed at scale, the DSA trader-traceability duties (Art. 30) apply once GISMATE is no longer a micro or small enterprise; until then they are exempt (Art. 29).
5. Lawyer review of all six texts before public launch.
