# GISMATE legal pack (status 9 Dec 2026)

**Legal review status: NOT REVIEWED.** Nothing in this pack has been reviewed by a lawyer. It is an engineering draft prepared for that review and is not legal advice. This status changes only when a named reviewer has actually read the texts.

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
| `EXPO_PUBLIC_STUORA_SUPERVISORY_AUTHORITY` | The data-protection authority of the federal state where the operator is actually established (see "Competent supervisory authority" below). Not assumed | Official name from the authority's website |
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

## Competent supervisory authority (decided by the operator's establishment, not assumed)

GISMATE is run by a private (non-public) body. Under Art. 55–56 GDPR and § 40 BDSG,
the competent authority is the data-protection authority of the **federal
state where the controller is established** (for a sole operator: where the
business is actually run, normally the registered business address; for a
company: its registered seat / main establishment). If the operator later
processes across EU borders from a German main establishment, that authority is
the lead authority (Art. 56).

**What I need from you:** the establishment address you will register
(Gewerbeanmeldung or company seat). I then fill in the authority from this table
and copy its exact current name from its website, because names change with
office-holders.

| State of establishment | Authority for the private sector |
|---|---|
| Baden-Württemberg | Landesbeauftragte(r) für den Datenschutz und die Informationsfreiheit Baden-Württemberg |
| Bayern | Bayerisches Landesamt für Datenschutzaufsicht (BayLDA), Ansbach |
| Berlin | Berliner Beauftragte(r) für Datenschutz und Informationsfreiheit |
| Brandenburg | Landesbeauftragte(r) für den Datenschutz und für das Recht auf Akteneinsicht Brandenburg |
| Bremen | Landesbeauftragte(r) für Datenschutz und Informationsfreiheit der Freien Hansestadt Bremen |
| Hamburg | Hamburgische(r) Beauftragte(r) für Datenschutz und Informationsfreiheit |
| Hessen | Hessische(r) Beauftragte(r) für Datenschutz und Informationsfreiheit |
| Mecklenburg-Vorpommern | Landesbeauftragte(r) für Datenschutz und Informationsfreiheit Mecklenburg-Vorpommern |
| Niedersachsen | Landesbeauftragte(r) für den Datenschutz Niedersachsen |
| Nordrhein-Westfalen | Landesbeauftragte(r) für Datenschutz und Informationsfreiheit Nordrhein-Westfalen |
| Rheinland-Pfalz | Landesbeauftragte(r) für den Datenschutz und die Informationsfreiheit Rheinland-Pfalz |
| Saarland | Unabhängiges Datenschutzzentrum Saarland |
| Sachsen | Sächsische(r) Datenschutz- und Transparenzbeauftragte(r) |
| Sachsen-Anhalt | Landesbeauftragte(r) für den Datenschutz Sachsen-Anhalt |
| Schleswig-Holstein | Unabhängiges Landeszentrum für Datenschutz Schleswig-Holstein |
| Thüringen | Thüringer Landesbeauftragte(r) für den Datenschutz und die Informationsfreiheit |

The Digital Services Act coordinator for Germany is the Bundesnetzagentur
(relevant for DSA complaints, not for GDPR).

## Compliance review points for counsel (engineering view, not legal advice)

| Area | What GISMATE does today | Open questions for counsel |
|---|---|---|
| GDPR | Privacy notice per data type; export (Art. 15/20) incl. all tables after security fix F-09; in-app deletion; verification codes stored as salted hashes; attempts purged after 30 days; processors Supabase (Frankfurt), web host, email provider | Legal basis for directory and university verification (contract vs consent); retention of address-level block hashes after deletion (security review F-04, F-19) and its disclosure; DPAs accepted in each provider dashboard; Art. 30 record; transfer assessment for any US provider (AI is off) |
| Minors | 16+ confirmation at sign-up; no age verification beyond self-declaration; no ads | Whether self-declaration is sufficient for messaging and trips/events between strangers; youth-protection duties (JuSchG/JMStV) for any 16–17-year-old users; GDPR Art. 8 not engaged if processing is not based on consent |
| DSA (hosting / online platform) | Notice and action in app (Art. 16); statement of reasons sent on every moderation action (Art. 17); contact points (Art. 11/12) in Impressum; human review | Micro/small-enterprise exemptions (Art. 19, 29) and when they end; internal complaint handling (Art. 20) once exemptions end; transparency reporting |
| Marketplace and consumer law | Members deal directly; GISMATE takes no payment and is not a party; jobs/trips/events are pre-reviewed | Trader vs private seller labelling (Art. 30 DSA once applicable; PAngV for business prices); P2B Regulation once businesses pay (see GISMATE_REVENUE_AND_SUSTAINABILITY.md); §§ 327 ff. BGB for the free service; distance-selling and VAT once any paid product exists |
| User-generated content | Community guidelines; reporting of listings, messages, group posts and people; suspension with stated reasons | Liability privilege conditions (Art. 6 DSA) and takedown timing; handling of illegal-content notices from authorities |
| Institutional verification | Email-code proof only; no documents; admin-curated domains; independence notice that GISMATE is not run or endorsed by any university | Whether naming universities in the app needs any permission; wording of "verified student" (no institutional confirmation implied); the GISMA name question in the trademark file |
| Brand | Independence notice in footer, terms and Impressum | See docs/GISMATE_TRADEMARK_DUE_DILIGENCE.md |
