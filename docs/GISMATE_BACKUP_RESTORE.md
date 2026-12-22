# GISMATE backup and restore (€0)

Status: procedure **verified locally** (L). Restore into a hosted Supabase project is **not yet rehearsed**. Nothing here has run against staging or production.

## Why this exists

Supabase Free has no automatic backups. Supabase's own guidance is a logical dump stored off-site. The weekly job in `.github/workflows/ops-monitor.yml` already existed, but it had never been restored, and the drill showed it was unsafe to restore:

- **REVOKEs lost (security).** `--no-privileges` dropped every GRANT and REVOKE. Restoring that dump gave 37+ `private` security-definer functions default PUBLIC EXECUTE in place of their revocations. The mutation run of the drill proved this.
- **Managed schemas dumped wholesale.** `auth` and `storage` were dumped schema-and-data, which collides with the managed objects of a new project.
- **Objects on managed tables missing.** GISMATE's triggers on `auth.users` and its RLS policies on `storage.objects` belong to managed tables, so a schema dump misses them.
- **Unpinned image.** It ran `postgres:17` from Docker Hub without pinning.

## What a backup contains

`scripts/backup/gismate-backup.sh` produces one age-encrypted tar:

| Part | Content |
|---|---|
| `app.dump` | `public` + `private`: schema, data **and privileges** (`--no-owner`) |
| `platform-data.dump` | Data only: `auth.users`, `auth.identities`, `auth.mfa_factors`, `storage.buckets`, `storage.objects` (metadata) |
| `platform-ddl.sql` | Replayable GISMATE triggers on auth/storage tables and all auth/storage policies |
| `manifest.tsv` | Rows + content hash per table |

- **Consistency:** an exported read-only Repeatable Read snapshot is shared by both dumps and the DDL/manifest queries. The exporter stays open until capture completes; failure aborts capture. The backup needs a session-capable database connection and sufficient time for the transaction; it does not pause ordinary writes.
- **Encryption:** age with the owner's **public** key only (`GISMATE_BACKUP_AGE_RECIPIENT`). The private key never enters GitHub, the repository or a log.
- **Storage:** not in GitHub. The repository is public, so the workflow refuses to store a backup as an artifact there. A private, access-controlled place is an open owner decision; until then the owner runs the backup by hand and keeps the encrypted file.
- **Retention:** the owner downloads a copy monthly to their own encrypted storage, for retention beyond 30 days.

**Not included:** Storage *file contents* (listing photos, group files). These are objects in Supabase Storage, not database rows. A €0 option is a separate job that lists and downloads bucket objects with a service key and encrypts them the same way. It needs the service-role key as a GitHub secret, which is an owner decision. The separate procedure and what is still open: [STORAGE_OBJECT_RECOVERY](ga/STORAGE_OBJECT_RECOVERY.md).

## Verified locally: `scripts/backup/restore-drill.sh` (also a CI job)

The drill runs entirely in isolation:
- a throwaway PostgreSQL cluster on a Unix socket only, with no TCP;
- the Supabase stand-in (`supabase-shim.sql`) plus all 63 migrations;
- synthetic rows (`example.invalid`);
- a throwaway age key.

It then runs the real backup and restore scripts.

Result on 2026-12-13 (`restore-drill.sh`, PostgreSQL 16):
- **Data:** 57 tables identical in row counts and content hashes.
- **Security catalogue:** 417 entries identical, compared as effective privileges (`acldefault`). These cover functions with their bodies, security-definer flags, `search_path` and ACLs; policies, including storage; triggers, including on `auth.users`; RLS flags; and table, schema and default ACLs.
- **Negative checks:**
  - restoring into a non-empty target is refused;
  - a wrong key is rejected;
  - one changed byte in the ciphertext is rejected;
  - the file is unreadable as a tar without decryption.
- **Mutation:** the old `--no-privileges` dump fails the drill.
- **Concurrent-write regression:** the drill deliberately deletes a synthetic account and updates a profile between the two dumps; only a consistent pre-mutation snapshot can restore with matching foreign keys and manifest. CI must demonstrate this before promotion.

## Restoring

1. Create an **empty** target: a new Supabase project in the same region, or an isolated local database with `scripts/backup/supabase-shim.sql`. Never use a database that holds data; the script refuses non-empty targets.
2. Verify the artifact: `sha256sum -c gismate-<stamp>.sha256`.
3. Run `TARGET_URL=… IDENTITY=<age identity file> scripts/backup/gismate-restore.sh gismate-<stamp>.tar.age`.
   - It restores platform data, then the app schemas, then GISMATE's triggers and policies on platform tables.
   - It then compares every table against the manifest and stops on the first error.
4. Run `scripts/schema-catalog.sql` on the target and compare it with the last known staging catalogue.
5. Redeploy Edge Functions and secrets (they are not in the database), point the app at the new project, and rotate keys.

## Not yet verified (honest gaps)

- **No hosted restore yet.** On Supabase, `postgres` is not a superuser. Whether it may load `auth.users` and `storage.objects` data, and create triggers and policies there, has not been tested on hosted infrastructure.
  - Next step: one rehearsal into a fresh Free project. That needs the owner's approval; a paused project does not count towards the two active Free projects.
- **Workflow never run.** The backup job has never run against a real project, because `GISMATE_BACKUP_DB_URL` and `GISMATE_BACKUP_AGE_RECIPIENT` are not set.
- **Not on `main`.** `ops-monitor.yml` only schedules from the default branch, and merging needs approval.
- **Restore time (RTO) unmeasured.** It is not measured at real data volume. Staging currently has few rows.

## Owner actions (no cost)

1. Run `age-keygen -o gismate-backup.key` on your own computer. Keep the key file offline, in two places.
2. Add its public line (`age1…`) as the `GISMATE_BACKUP_AGE_RECIPIENT` secret. Add the staging session-pooler URL, preferably for a read-only role, as `GISMATE_BACKUP_DB_URL`.
3. Approve merging the workflow change to `main`; scheduled and manual runs only start from the default branch. Then run it once manually, download the artifact and run `gismate-restore.sh` locally against a shim database to confirm.
