# Monitoring activation and incident response (19 December 2026)

Goes with [OPERATIONS_RUNBOOK](OPERATIONS_RUNBOOK.md), which lists the signals and the off-switches. **Monitoring does not run today.**

## Switch monitoring on

1. The release candidate reaches `main` (owner approval needed). Scheduled workflows run only from the default branch.
2. Repository secrets: `GISMATE_STAGING_URL`, `GISMATE_STAGING_PUBLISHABLE_KEY`. Not the production ones yet.
3. Run `ops-monitor` by hand and **open the log**: it must show `/auth/v1/health -> 200`.
4. Break it on purpose once (wrong URL secret), confirm the failure email arrives, and restore the secret.

Three traps:
- **Green can mean "not configured".** The job skips without secrets and still succeeds. Step 3 is the only proof.
- GitHub switches off schedules in a public repository after 60 days without activity. Check on the first of each month.
- The check runs every 6 hours and covers sign-in and database API only: not the website, functions or email. Before public launch, add a free outside check of the website every 5 minutes. That needs an account, so it is an owner decision.

## Severity

| Level | Example | Start within | Tell users |
|---|---|---|---|
| S1 | Personal data exposed; account takeover; data loss | 1 hour, day or night | as the law requires, and when it helps them protect themselves |
| S2 | Sign-in, messages or the whole site down | 4 hours | notice in the app or on the site |
| S3 | One feature or provider down | next day | the app's own notice is enough |
| S4 | Cosmetic | weekly list | no |

These times are a proposal for one person on call. They are not a promise to users.

**Roles:** the owner is incident lead and the only one with production access. There is no deputy. If the owner is unreachable, nobody can act. Name a deputy before public launch, or accept the risk in writing.

## Record (copy for every S1 or S2)

```
Number:            Level:
Noticed (UTC):     How:
Started (UTC):     Ended (UTC):
What users saw:
Personal data affected? kinds, people, period:
Switch used:       By whom, when:
Cause:
Authority informed / not informed, why:
Follow-ups, owner, date:
```

## Texts, to be adapted and legally checked before use

**Outage, DE:** „GISMATE ist gerade nicht oder nur teilweise erreichbar. Wir arbeiten daran. Deine Daten sind nach jetzigem Stand nicht betroffen. Nächste Information bis [Uhrzeit].“
**Outage, EN:** "GISMATE is down or only partly available. We are working on it. As far as we know, your data is not affected. Next update by [time]."

**Personal data, DE:** „Am [Datum] hatten Unbefugte möglicherweise Zugriff auf [Daten] deines GISMATE-Kontos. Wir haben [Maßnahme]. Bitte [Schritt, z. B. Passwort ändern]. Mögliche Folgen: [Folgen]. Fragen: [Kontakt].“
**Personal data, EN:** "On [date], unauthorised people may have had access to [data] of your GISMATE account. We have [measure]. Please [step, e.g. change your password]. Possible consequences: [consequences]. Questions: [contact]."

Use "not affected" only after checking.

## Practice before launch

| # | Scenario, on staging | Pass |
|---|---|---|
| T1 | AI provider returns errors all day | keyword search answers; assistant switched off in under 10 minutes |
| T2 | A bad function version | previous package redeployed in under 30 minutes, checksum confirmed |
| T3 | Database lost | latest backup restored into an empty project; time measured |
| T4 | Service key leaked | key rotated, functions redeployed, old key refused |
| T5 | Report of exposed data (on paper) | record filled in; notify-or-not decided within an hour |

None has been practised. T3 was drilled in CI with synthetic data only.
