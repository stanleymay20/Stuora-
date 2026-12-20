# Backups: free local procedure first, remote options second (19 December 2026)

**No backup of staging exists yet.** This is the procedure for the first one. Nothing was bought or created.

## A. Local encrypted backup: €0

**Once**
1. Use a computer with full-disk encryption on (FileVault, BitLocker or LUKS).
2. Install PostgreSQL 17, age and Python 3. macOS: `brew install postgresql@17 age`. Windows: see below.
3. Create **two** folders, one for backups and one for the key, best on a USB drive. Both must lie outside any Git repository and not be synchronised to a cloud service. The command refuses otherwise.

**Windows, once** (about 20 minutes; Windows 10 or 11)
1. Open PowerShell as administrator, run `wsl --install -d Ubuntu`, restart, and choose a user name and password for Ubuntu.
2. In the Ubuntu window:
   ```
   sudo apt update && sudo apt install -y postgresql-common age python3 git
   sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
   sudo apt install -y postgresql-17
   git clone https://github.com/stanleymay20/Stuora-.git ~/gismate
   cd ~/gismate && git checkout qa/employer-e04
   mkdir -p ~/gismate-backup ~/gismate-key
   ```
3. Later, from `~/gismate`: `git pull`, then the command below. Copy results to Windows with `explorer.exe ~/gismate-backup`.

**Each backup**, weekly and before every staging migration
1. From the reviewed commit, run `scripts/backup/staging-backup-and-verify.sh <backup folder> <key folder>`.
2. Paste the session-pooler connection string when asked. Input is hidden. Only stuora-staging is accepted: the address is checked part by part, and the database must identify itself.
3. The script backs up from one consistent snapshot, encrypts, restores into a throwaway local database, compares every table and the security catalogue, and writes a proof file.
4. Copy the `.age` file to a second medium, for example a USB drive kept elsewhere.

**Key:** copy `gismate-backup.key` from the key folder to a password manager and one offline copy. Without it no backup can be opened.

**Plain data on your disk:** while the command runs, a private folder holds the unencrypted copy. It is removed at the end, also after Ctrl+C. After a crash or power cut the next start removes it.

**Keep** the last 8 weekly files, and the last one before each migration for 30 days. Delete older ones on both media. Deleted accounts must not live on in old backups.

**Send on only** the `.proof.txt` file. Never the backup, the key or the connection string.

| Covered | Not covered |
|---|---|
| Accounts, password hashes, identities, MFA factors, all app tables, rules, functions, triggers | Files (staging has none): [STORAGE_OBJECT_RECOVERY](STORAGE_OBJECT_RECOVERY.md) |
| List of stored files | Project settings, Auth settings, secrets, templates: re-enter by hand |

**Limits:** it depends on one person remembering. Up to a week of data can be lost. Proven against a local stand-in and in CI, not yet against staging.

## B. Remote storage: proposal, nothing ordered

The encrypted file is small. Staging is far under 1 GB; a first-city launch is estimated at 200 MB to 1 GB before compression. Eight copies fit in 10 GB for a long time.

| Option | Cost for GISMATE | For | Against |
|---|---|---|---|
| **1. Hetzner Storage Box BX11**, 1 TB | **€3.81 a month** incl. 19 % VAT, about €46 a year | Germany or Finland, data processing agreement, snapshots, plain SFTP, cancel any time | Paid; more space than needed |
| 2. Cloudflare R2 | €0 up to 10 GB, then $0.015 per GB a month | EU jurisdiction can be set; account exists already | US company; one lost Cloudflare account would hit web app and backups together; needs a payment method |
| 3. Backblaze B2 | $0 up to 10 GB, then about $6.95 per TB a month | Cheap, has an EU region | US company, another contract |
| 4. Private GitHub repository | €0 within 500 MB of artifacts | Workflow nearly ready | Too small soon; US; code and backups in one account |

Prices checked 19 December 2026 on the providers' pages (B2's per-TB price from secondary sources). Confirm at checkout.

**Recommendation:** start with A now. Before real students use the service, add **option 1**, because automatic off-site copies in Germany remove the dependence on one person, for about €4 a month. If €0 is a must, take option 2 in EU jurisdiction.

Whichever is chosen:
- upload already-encrypted files only; the private key never goes there;
- an upload credential that can add but not delete or read, where the provider allows it;
- name the provider in the privacy notice and sign its data processing agreement;
- restore from the remote copy once before relying on it.

**Owner decision:** option, and approval of the cost.
