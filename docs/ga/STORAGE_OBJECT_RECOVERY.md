# Recovering stored files

The database backup holds only the *list* of files (`storage.objects`), not the files. Restoring it alone gives listings whose photos do not load. This is a separate procedure.

**Staging, 19 December 2026:** three private buckets (`avatars`, `listing-media`, `stuora-group-files`), **0 files**. Nothing can be lost today, and nothing has been tested with real files.

## Backup
1. Take the database backup first. Then copy the files, so every listed file had a chance to be copied.
2. Copy every object of the three buckets with its bucket, path, size, type and SHA-256 into a list.
3. Encrypt files and list with `age` for the owner's public key, before they leave the machine.
4. Store them in **private, access-controlled** storage. Never in this repository, its releases or its workflow artifacts: the repository is public.
5. Apply the same retention to files as to the database. Deleted accounts must not live on in old file copies beyond it.

## Restore
1. Restore the database into an isolated project and compare the security catalogue.
2. Check that the three buckets exist, are **private**, and have their size and type limits.
3. Upload each file to its original bucket and path through the Storage API. Do not write to `storage.objects` by hand.
4. Compare count, size and SHA-256 with the list. Report both directions: listed but missing, present but not listed.
5. A listed file that is missing: remove the reference or ask the owner to upload again. A file nobody lists: delete it.
6. With two synthetic accounts, confirm that a stranger cannot open a private file.

## Re-apply deletions
Accounts deleted after the backup come back with it. Before reopening, delete them and their files again.

## Open
- Private storage for scheduled backups: **owner decision** (may cost money).
- A copy job with its own narrow credentials, and one tested restore with synthetic files. **Required before public uploads open.**
