# GISMATE production infrastructure plan

Prepared 9 December 2026. **Proposal only. Production is not authorised; nothing
here has been run against production or any other project.**

## 1. Current Supabase capacity (read-only check, 9 Dec 2026)

Organisation `olnrnjxahvkhjkmjhavf` ("Stanley Osei-Wusu"), **Free plan**.

| Project | Ref | Status | Role |
|---|---|---|---|
| stuora-staging | `uptjcspizukpjcoayhtn` | ACTIVE | GISMATE staging |
| stanleymay20@yahoo.com's Project | `mljmifovcthvtuquvyzf` | INACTIVE (paused) | GISMATE production (October foundation schema only) |
| scrolluniversity-beta-staging | `wkovydojjpjncyjxkail` | INACTIVE (paused) | Scroll University — **not touched, not to be touched** |

Supabase rules that decide the options (supabase.com billing docs):

- You get **two active free projects in total**, counted across every
  organisation where you are Owner or Administrator. Paused projects do not count.
- Free projects pause after about a week without activity. Free has no daily
  backups or point-in-time recovery; leaked-password protection, session
  timeouts and removal of Supabase email branding are paid features.
- One organisation cannot mix Free and Pro projects.

**Conflict:** restoring GISMATE production while GISMATE staging is active uses
both free slots. From then on, Scroll University could only be restored by
pausing a GISMATE project. The plan must not make you choose between them.

## 2. Options

| | A. Free, rotate GISMATE staging | B. Separate GISMATE Pro organisation (recommended before public beta) | C. Everything on Free, permanent |
|---|---|---|---|
| Setup | Production + one free slot kept for Scroll University; GISMATE staging is paused between release cycles and resumed only when Scroll University is paused | New organisation "GISMATE" on Pro; transfer the GISMATE production project into it; staging stays free in your current organisation | Production and staging both active |
| Scroll University | One slot always free for it | Both free slots free for it and GISMATE staging | **Blocked** |
| Cost | €0 | Pro US$25/month per organisation, includes US$10 compute credit (covers one Micro project); exact checkout price incl. VAT to be shown before any purchase | €0 |
| Backups | Weekly encrypted dump (§4) only | Daily backups kept 7 days + weekly dump | Weekly dump only |
| Auto-pause risk | Mitigated by 6-hourly health checks | None | Mitigated |
| Security extras | — | Leaked-password protection, session controls | — |
| Fit | Private beta | Public beta and GA | Not acceptable (violates the "do not disrupt other projects" rule) |

Recommendation: **A for private beta** (no spending), **B before public beta**
(needs your purchase approval). Transferring a project between organisations
keeps its ref and URL, so the app configuration does not change.

## 3. Migration dependency analysis

The repository has 57 forward migrations (`supabase/migrations`), applied in
file-name order. Production holds only the October foundation set; staging holds
all except `20261124121000_private_listing_media_bucket` (held until photo
qualification).

| Group | Files | Depends on | Notes |
|---|---|---|---|
| Foundation | 20261011…–20261012… (10) | Supabase `auth`, `storage` | Already on production |
| Moderation, safety, groups | 20261018…–20261026… (21) | Foundation | Suspensions, reports, groups, blocks |
| Media, files, community | 20261119…–20261127… (18) | Groups, moderation | `20261124121000` deliberately held |
| Open registration (GA) | 20261209100000 → 20261209170000 (8) | All of the above | Order is strict: 100000 creates tables and the `content_audience` type that 110000–170000 use |

Rules: apply in order; never skip a file except the held media bucket; read
back schema fingerprints after each group (method in the security review §6);
the security advisor must show no new finding types.

Rollbacks exist for the 8 GA migrations and the 9 late-November migrations
(17 files in `supabase/rollback`; the GA set's exact schema round trip is tested).
Earlier migrations are forward-only.

## 4. Backup and restore

| Layer | What | Where | Status |
|---|---|---|---|
| Weekly logical dump | `scripts/backup/gismate-backup.sh`: `public` + `private` with privileges, auth/storage data only, GISMATE triggers/policies on platform tables, manifest; encrypted with `age` to your public key | GitHub Actions artefact, kept 30 days | Restore **verified locally** by `scripts/backup/restore-drill.sh` (CI job); workflow **inactive until you add** `GISMATE_BACKUP_DB_URL` and `GISMATE_BACKUP_AGE_RECIPIENT` and approve the merge. See `GISMATE_BACKUP_RESTORE.md` |
| Pre-change dump | Same command, run manually before every production migration or rollback | Your computer, encrypted | Procedure |
| Pro daily backups | Supabase-managed, 7 days | Supabase | Only with option B |
| Storage objects | Listing photos and group files | Not covered by `pg_dump` | Photos are off; before enabling, add a storage sync (open item) |

The private key never enters GitHub. Keep it in your password manager and on
one offline medium.

**Restore drill (must pass once before public beta):**

1. Download the newest artefact; check its SHA-256.
2. `age -d -i key.txt gismate-<stamp>.dump.age > gismate.dump`
3. Restore into a **scratch** project or a local Postgres 17 (`supabase start`),
   never over a live project: `pg_restore --no-owner --no-privileges -d "$SCRATCH_URL" gismate.dump`
4. Verify: row counts of profiles, listings, messages match the source at dump
   time; run `tests/hosted/gismate-role-matrix-staging-rollback.sql` against the
   scratch database; record duration (this is the measured restore time).
5. Delete the scratch copy.

On the free plan a scratch project needs a free slot, so the drill is run
locally (`supabase start`) to keep Scroll University's slot free.

## 5. Disaster recovery

| Scenario | Target (private beta / GA) | Response |
|---|---|---|
| Bad migration | Data loss 0 / service back < 1 h | Stop; pre-change dump exists; forward fix preferred; rollback per §7 |
| Project paused by free tier | < 15 min | Health check alerts; restore project in dashboard (counts against the two-slot limit) |
| Data corruption or deletion by a bug | RPO 7 days (A) / 24 h (B) | Restore latest good dump into scratch, extract affected rows, repair in place |
| Region outage (eu-central-1) | Best effort | Read-only status page; restore dump to another EU region if prolonged |
| Leaked service key | < 1 h | Rotate keys in dashboard, redeploy Edge Functions, revoke sessions, review logs |
| Compromised admin account | < 1 h | Remove from `private.platform_admins` / `public.moderators`; review audit fields of decisions |

## 6. Monitoring and alerting

| Signal | Tool (free) | Status |
|---|---|---|
| Backend up (Auth + REST) every 6 h | `ops-monitor.yml`; failure emails the repo owner | Written; needs the staging secrets |
| Web origin up, TLS valid | Same workflow can add the Cloudflare URL once it exists | Open |
| App errors (web + native) | Sentry Developer (free, 1 user) or similar; owner chooses; needs a DPA review | Open, decision |
| Edge Function 5xx, Auth email failures | Supabase dashboard logs; weekly manual review on Free | Open |
| Security advisor drift | Run `get_advisors` after every migration | Procedure |

## 7. Production rollback when users already exist

Rolling back after launch can destroy data that only the new schema can hold.
Order of preference:

1. **Turn it off, keep the data.** Web: Cloudflare Pages instant rollback to the
   previous deployment. Features: remote flags (`EXPO_PUBLIC_*` builds) off.
   Auth hook: off. No schema change.
2. **Forward fix.** A new migration that corrects the problem. Default choice.
3. **Schema rollback**, only if 1–2 cannot contain the harm:
   1. Announce maintenance; set the app read-only (pause posting via flags).
   2. Take and verify a pre-rollback dump (§4).
   3. Export the rows the rollback will drop or reshape:
      university affiliations, verification challenges, institution requests,
      audience choices on listings/groups/profiles, reports with a deleted
      reporter (dropped by the 170000 rollback), address-level blocks.
   4. Run the `.down.sql` files newest first. Each runs in one transaction.
   5. Re-import what the old schema can hold (e.g. affiliations as notes for
      later re-verification); notify affected users if their verification is lost.
   6. Read back fingerprints; run the role matrix; lift read-only.
4. **Restore from backup** only for corruption; it loses everything since the
   dump, so it needs your explicit decision with the data-loss window stated.

Never roll back on a live project without steps 3.2 and 3.3.

## 8. Capacity and cost projections

Free-plan limits that matter first: 500 MB database per project, 1 GB file
storage, 5 GB egress, 50,000 monthly active users, 500,000 Edge Function calls.

| Stage | Users (assumption) | DB size (estimate) | Egress | Fits Free? | Indicative monthly cost |
|---|---|---|---|---|---|
| Private beta | ≤ 200 | < 50 MB | < 1 GB | Yes | €0 (option A) |
| Public beta | 1,000–3,000 | 50–200 MB | 2–8 GB | Egress tight once photos are on | €0 (A) or ~US$25 + VAT (B) |
| GA (first city) | 5,000–20,000 | 200 MB–1 GB | 10–50 GB | No | ~US$25–35 + VAT (Pro + usage) |

Estimates assume about 10 KB per message, 2 KB per listing and photos served
from storage at 200 KB each. They are assumptions to be replaced by measured
numbers from the private beta. Other GA costs (separate approval each):
domains (~€15/year), Apple Developer renewal (US$99/year, status to verify),
optional error monitoring, optional external penetration test. Cloudflare
Pages and Brevo Free are €0 within their limits.

## 9. What needs you

1. Choose A or B (B is a purchase; exact checkout price with VAT shown first).
2. Add the monitoring secrets for staging (publishable key is not secret, but keep it in Actions secrets).
3. Create an `age` key pair; add the public key as `GISMATE_BACKUP_AGE_RECIPIENT`.
4. Provide a backup connection string (staging first) as `GISMATE_BACKUP_DB_URL`.
5. Authorise production when the gates in the rollout pack are met.
