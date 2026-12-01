# Hosted cleanup and disaster recovery

## Status and cost estimate

The prepared workflow revision is manual-only: it retains
`workflow_dispatch` and intentionally omits scheduled triggers until they are
approved. The published default-branch workflows must be checked separately
before assuming schedules are disabled. Both workflows share a non-cancelling
concurrency group so they do not overlap.

The one-shot hosted cleanup command is `npm run db:cleanup:neon:once`. It uses
the direct database endpoint, the restricted cron role, and the ignored Neon
configuration files; it drains every eligible private-file batch, retries
transient failures, and exits nonzero if it cannot finish.

The initial planning measurement reported **9,953,280 bytes (about 9.5 MiB)**
of database storage and zero private objects. Treat these as historical
baseline values, not the current inventory or a measured compressed backup: a
PostgreSQL logical dump can differ in size from relation storage, and the
object portion grows with uploads. Recheck storage and free quota before
enabling backups. A conservative 30-copy baseline is about **300 MiB before
compression**. Reserve **1 GiB** for the current demo and reassess after real
demo files are present. For example, a retained 50 MiB object adds roughly 50
MiB to each full paired backup, or about 1.5 GiB across 30 daily copies.

Google accounts provide up to **15 GB shared across Drive, Gmail, and Photos**;
that is the practical ₹0 independent destination, subject to your account's
remaining quota. The current bucket has no objects, so the baseline does not
include any private-file bytes.

The workflow uses rclone with a custom Google OAuth client and the narrow
`drive.file` scope. It creates the dedicated backup folder and copies only the
age-encrypted archive and checksum sidecar there. Configure OAuth for the
Google account that owns the destination; do not select the broad `drive`
scope. If Google requires a payment card, paid plan, or a consent flow you are
not comfortable approving, stop and leave scheduled backups disabled. Check
that your Drive account has enough free quota before enabling a run.

## Snapshot and privacy behavior

The backup worker connects to PostgreSQL using `DATABASE_DIRECT_URL` and the
restricted `campusconnect_backup_login`. It opens a repeatable-read,
read-only transaction, exports a PostgreSQL snapshot, and reads the
`file_assets` inventory in that snapshot. `pg_dump --snapshot` uses the same
snapshot. The worker archives only the object keys in that inventory and
verifies each file against its database SHA-256 and size before publishing the
manifest.

Uploads completed after the snapshot are excluded together with their later
database rows. If cleanup or a user deletion removes an object after the
snapshot but before it is read, the backup fails and publishes no complete
backup set; it never claims that a missing object is recoverable. If the object
was archived before deletion, the snapshot and archive remain paired. Cleanup
and backup workflows are serialized to reduce this race.

The GitHub workflow packages the SQL archive, object archive, and manifest,
encrypts the package with `age`, and copies only the ciphertext and its
SHA-256 sidecar to the dedicated `CampusConnectBackups` folder on the configured
rclone remote. It does not upload recovery data as a GitHub Actions artifact. A 30-day retention rule
removes older Drive files from that dedicated folder. Workflow logs contain
status and counts only; connection credentials, object keys, and archive
contents are not printed. Expiration permanently removes only old files inside
the dedicated folder: rclone otherwise moves deleted Drive files to Trash,
which can continue consuming the shared quota.

## Recovery-key handling

Generate an age key pair locally with `age-keygen`. Keep the private key in two
separate secure locations, for example an encrypted removable drive and a
password manager. Do **not** put the private key in GitHub, Google Drive, the
repository, or the backup archive. The GitHub repository needs only the public
recipient (`BACKUP_AGE_RECIPIENT` repository variable), which can encrypt but
cannot decrypt. The age private key is required to recover when GitHub, Neon,
or the Google OAuth configuration is unavailable.

To recover, download the `.tar.gz.age` file and matching `.sha256` sidecar from
Google Drive using the Drive website or rclone. Verify the sidecar with
`sha256sum -c`, decrypt using the separately held age private key, and extract
the package into a private local directory. Verify the database and object
archive hashes against the included manifest before restoring. Restore only to
a newly created disposable database and private bucket; initialize the
restricted runtime roles, verify each object hash, then start the app against
that restore target and test authorized and denied file access.

## GitHub Actions configuration

The local, ignored preparation file is
`.env.phase5.local`. Do not commit it or paste any of its values into chat.
Use it only as a private checklist for the GitHub settings below:
Keep the rclone OAuth configuration at
`%USERPROFILE%\.config\rclone\rclone.conf` and the separate age private key at
`%USERPROFILE%\.config\age\campusconnect-recovery-key.txt`; neither file
belongs in this repository. The confirmed local remote name is
`compusconnect-drive`; set the matching `RCLONE_REMOTE` Actions variable when
configuring repository variables. Configure rclone with the restricted
`drive.file` scope and let the job create its own `CampusConnectBackups` folder.

Use a custom OAuth client in Google Cloud Console rather than rclone's shared
client ID. Enable the Google Drive API, configure the OAuth consent screen for
your own account, request only `drive.file`, and create a Desktop OAuth client
for rclone. Save the resulting rclone configuration locally at the path above.
Do not set a billing account or change the Drive plan for this demo; stop if
the console requires either. Google documents the [15 GB shared personal
storage quota](https://support.google.com/drive/answer/6374270?hl=en), the
[Drive `drive.file` scope](https://developers.google.com/workspace/drive/api/guides/api-specific-auth),
and [OAuth verification
requirements](https://support.google.com/cloud/answer/13463073?hl=en); rclone
documents [custom Google Drive client
IDs](https://rclone.org/drive/#making-your-own-client-id).

Repository **Settings → Secrets and variables → Actions**:

| Secret                                                   | Purpose                                                         |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| `DATABASE_DIRECT_URL`                                    | Credential-free direct Neon endpoint with `sslmode=verify-full` |
| `DB_CRON_PASSWORD`                                       | Password for the restricted cron role                           |
| `DB_BACKUP_PASSWORD`                                     | Password for the read-only backup role                          |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`                  | Private object-storage location                                 |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`               | Cleanup credential with object write/delete scope               |
| `S3_BACKUP_ACCESS_KEY_ID`, `S3_BACKUP_SECRET_ACCESS_KEY` | Backup credential with read-only object scope                   |
| `RCLONE_CONFIG`                                          | rclone Google Drive OAuth configuration; keep private           |

Repository **Settings → Secrets and variables → Actions → Variables**:

| Variable                  | Purpose                                                            |
| ------------------------- | ------------------------------------------------------------------ |
| `BACKUP_AGE_RECIPIENT`    | Public age recipient, never the private key                        |
| `EXPECTED_NEON_BRANCH_ID` | Guard allowing jobs to access only the confirmed disposable branch |
| `RCLONE_REMOTE`           | Name of the Google Drive remote in the rclone configuration        |

GitHub documents repository [Actions secrets and
variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).
After the manual-only revision is published, an approved `workflow_dispatch`
run reads the database and private objects, encrypts the paired archives,
uploads only ciphertext plus its checksum to Drive, and prunes the dedicated
folder to 30 days. Add a schedule only after a separate review and explicit
approval. Recovery remains possible without Neon or GitHub: use the age
private key stored separately to decrypt the copy retrieved from Drive.

Use the direct endpoint and restricted Neon roles; do not put pooled application
credentials in the backup or cleanup secrets. Storage credentials are
branch-scoped by Neon, so use credentials restricted to the disposable test
branch. The backup workflow requires only object reads. Cleanup requires object
deletion. The future restore test needs separate write credentials for its
disposable target bucket.

## Phase 5 historical restore verification — 2026-11-28

The manual paired-backup recovery check completed on 2026-11-28. The encrypted
archive was retrieved from Drive, checksum-verified, decrypted, and restored
into an empty local PostgreSQL database and a private RustFS S3-compatible
bucket. The manifest contained one synthetic PDF (636 bytes); its SHA-256
matched after restore. The app signed in as the restored owner and served the
file with that same checksum. Anonymous app access returned 401 and direct
anonymous bucket access returned 403. The restore took 131.9 seconds.

No additional hosted restore target was created. Only the synthetic source
account, asset row, and object were removed after verification; the Drive
archives were preserved. The manual one-shot cleanup command has not yet been
run. The prepared workflow revision is manual-only; the first scheduled
execution remains pending separate review and approval.

## Work package B — hosted backup #6 timed restore (2026-12-01)

### Source archive and integrity

- **Result: PASS.** Hosted encrypted backup run [#6](https://github.com/adityagupta000/resource_share/actions/runs/46597320746)
  used source commit `433ae72ee435c87c819203fbf84de968665df0f0`.
- The archive timestamp (capture start) was **2026-12-01 07:20:01.102 UTC**.
  The manifest was written at **07:20:26.181 UTC**.
- Archive:
  `backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age`
- Sidecar:
  `backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age.sha256`
- The independently downloaded archive matched its sidecar: **PASS**;
  encrypted archive SHA-256:
  `a5d8947e873dce48bef31d9869664f2d67985f18dfdb047a77d0f797685eda61`.
  Local age decryption and inner backup-set verification: **PASS**.
- The manifest-verified database dump was 13,680 bytes, SHA-256
  `951cdd1e6ba6102b35bc126020e661c672621827a82b5b425ec70ba99c15b9bb`.
  The uploads archive was 3,033,129 bytes, SHA-256
  `360a697058193d0f447862eb933defd55047aec2cbba11036723380272d8fdc1`.

### Timed isolated restore and migration reconciliation

- **Result: PASS.** A new disposable Compose project,
  `cc-restore-wpb-s3`, restored into database
  `campusconnect_restore_wpb_s3` and private RustFS bucket
  `cc-restore-wpb-b-20261201`. The database, bucket, application, and Mailpit
  were isolated; app, Mailpit, and RustFS container logs were disabled.
  Restore-only database, storage, and JWT credentials were newly generated and
  differed from the previous isolated restore credentials. The cron service
  was not started. No production database, bucket, Drive archive, or workflow
  schedule was changed.
- Before running the restore script, the new project had no containers,
  database/storage volumes, or network. Its database target was verified by
  Compose configuration. The restore script completed successfully in
  **11.430 seconds**.
- The restored snapshot contained 18 migration records, one ready migration
  state, 6 `file_assets`, 4 `auth.users`, 4 profiles, and 2 resources. The
  record set matched the archived SQL exactly; sorted migration-set SHA-256:
  `dd527664391ea60360c8d752f2cb6923034f99682262ea0fc536f0d64288a34e`.
- `20261130_phase09_preserve_resources_on_account_delete.sql` is absent from
  both the archived SQL and the fresh restore. This is a faithful restore of
  the captured state, not a restore defect. The migration was not applied as
  part of package B. Track this as a **production-snapshot migration gap as of
  the capture time**; present-day production migration state was not queried
  during this package and is not inferred here.
- The first archive-backed restore remains **duration not captured**. For this
  timed repeat, the clock started with archive verification at
  **2026-12-01 09:16:55.834 UTC** and stopped at the first successful
  authenticated PDF checksum at **09:45:44.544 UTC**. End-to-end recovery
  duration: **00:28:48.710**. Snapshot age at that checksum: **02:25:43.442**.

### Restored object and application access checks

- All **6** manifest objects were placed in the private test bucket and
  verified there by authenticated size and SHA-256 checks. The object keys are
  omitted; the manifest-matched inventory was:
  1. 275,101 bytes — SHA-256
     `6a3fee0b2830506dd8ee7ada6fd78e8ce3f588f4ad6565828a719f1d021a1292`
  2. 74 bytes — SHA-256
     `a878b901f60db5d1d71e3cf1646e98062fe4cf5393329a9eb521272ea7083fdc`
  3. 2,668,280 bytes — SHA-256
     `a0c8cea3a26c69c3f3342c735e9c4560367b47518f9624a8bd8824cc4cdfdf95`
  4. 74 bytes — SHA-256
     `a878b901f60db5d1d71e3cf1646e98062fe4cf5393329a9eb521272ea7083fdc`
  5. 92,392 bytes — SHA-256
     `17a2d4b90c462d0f9abd16daa587685cfff569349a8723bf8d90938bdc92bbe2`
  6. 653 bytes — SHA-256
     `73adf10db4007e5a7830c6800ae21414364c409c1ede8b2ce71240aa2d8410f8`
- The restored PDF owner existed and was confirmed. A password reset was
  requested and completed through the isolated app and Mailpit; owner sign-in
  passed. The restored resource detail route returned **HTTP 200**. The app
  download returned **HTTP 200**, 653 bytes, and the original PDF SHA-256
  matched.
- Signed-out `GET /api/files/{id}` returned **HTTP 401**. An unauthenticated
  direct read of the same, authenticated-verified S3 object returned **HTTP
  403 `AccessDenied`** (not a missing-object or connection error).
- A second synthetic student was registered, confirmed through Mailpit, and
  signed in independently. The owner uploaded a separate temporary PDF; the
  owner read it successfully (**HTTP 200**) and the unrelated account was
  denied (**HTTP 404**). The temporary fixture was deleted successfully; the
  bucket returned to the six restored objects.
- Credentials, account identities, reset/confirmation tokens, private keys,
  object keys, and plaintext backup contents are kept out of this report.

**Package B result: COMPLETE — PASS.** The timed isolated SQL restore, all six
S3 object checks, authenticated PDF checksum, signed-out and anonymous
denials, cross-account temporary-file denial, and this report are complete.
