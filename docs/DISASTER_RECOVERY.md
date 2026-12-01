# Hosted cleanup and disaster recovery

## Status and cost estimate

The Phase 5 historical workflow was manual-only. Work package C merged to
`main` as `20cee1332f741555b55c474cf0ff1dc77f8e6001`. The daily backup and
cleanup schedules are configured in that revision, but the
`ENABLE_HOSTED_SCHEDULES` repository variable is absent, so scheduled jobs are
disabled. Manual dispatch remains available. No production backup, cleanup,
or Drive pruning was run for package C. Both maintenance workflows share a
non-cancelling concurrency group so they do not overlap.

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
remaining quota. The initial planning baseline had no private objects; the
later read-only production inventory recorded six. Re-measure current object
size and Drive quota before making capacity decisions.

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
belongs in this repository. The local rclone alias is `compusconnect-drive`,
while the repository `RCLONE_REMOTE` value is `campusconnect-drive`; the
hosted retention dry-run succeeded with the repository setting. The local
OAuth configuration could not inventory Drive because its Google API consumer
project is no longer available. Do not treat the local config as current
production evidence. Configure rclone with the restricted `drive.file` scope
and let the job create its own `CampusConnectBackups` folder.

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

| Variable | Purpose |
| --- | --- |
| `BACKUP_AGE_RECIPIENT` | Public age recipient, never the private key |
| `EXPECTED_NEON_BRANCH_ID` | Guard requiring the intended Neon branch |
| `EXPECTED_S3_ENDPOINT_HOST`, `EXPECTED_S3_BUCKET` | Independent storage target guard; currently absent from repository variables |
| `PROTECTED_BACKUP_FILE` | Exact encrypted archive filename for the last recovery-verified pair; the workflow excludes it and its `.sha256` sidecar from pruning |
| `ENABLE_HOSTED_SCHEDULES` | Must be `true` to run scheduled jobs; currently absent, so schedules are disabled |
| `RCLONE_REMOTE` | Name of the Google Drive remote in the rclone configuration |

GitHub documents repository [Actions secrets and
variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).
The merged default-branch workflows include daily schedules, but scheduled
jobs skip while `ENABLE_HOSTED_SCHEDULES` is absent. Manual dispatch remains
available and can read production data, write encrypted backup files to Drive,
and permanently prune old Drive files; keep it paused unless separately
approved. Recovery remains possible without Neon or GitHub: use the age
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
archives were preserved. At the time of this Phase 5 check, the hosted
workflows were manual-only and no hosted cleanup had been run.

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

## Work package C — scheduled maintenance preparation (2026-12-01)

### Production inventory — read-only

The following inventory was collected without invoking production cleanup,
changing a schedule, writing to Drive, or pruning backups. Production was
`neondb` on Neon branch `br-calm-cake-bips8dnj`. The last verified hosted
backup was run #6 on source SHA
`433ae72ee435c87c819203fbf84de968665df0f0`; see the run URL in Package B.
Its storage destination was separately listed read-only and contained six
objects in `campusconnect-files`. `pg_cron` was not installed, `cron.job` did
not exist, and no Compose cron container was running. The Compose cron
configuration targets its own `db` service, not production.

| Operation | Owner and actual invocation | UTC schedule / timezone | Rule | Permissions | Last known success |
| --- | --- | --- | --- | --- | --- |
| Encrypted backup and Drive retention | Hosted encrypted backup workflow invokes the snapshot worker, packages/encrypts the pair, uploads both files, then prunes the dedicated Drive folder. | Daily `17 2 * * *` UTC (07:47 IST) is configured on `main`; scheduled job is skipped because `ENABLE_HOSTED_SCHEDULES` is absent. Manual dispatch remains available. | Retain 30 days; older Drive files are permanently removed (`--drive-use-trash=false`). | Read-only database and bucket credentials; Drive write and permanent-delete access. | Backup #6 succeeded on 2026-12-01 at 07:20:01.102 UTC. No scheduled run has been observed. |
| Expired lost items | Hosted/Compose cleanup worker explicitly invokes `public.cleanup_expired_items()`; defining the SQL function alone did not schedule it. | Daily `47 3 * * *` UTC (09:17 IST) is configured on `main`; scheduled job is skipped because `ENABLE_HOSTED_SCHEDULES` is absent. Manual dispatch remains available. | Lost items expire 7 days after creation; claimed items expire 24 hours after claim. The worker archives expired rows, then queues their assets for deletion. | Restricted cleanup DB role plus private-storage object delete permission. | No successful cleanup is verified against the current production branch. Historical hosted cleanup #1 targeted a different branch. Isolated proof below passed. |
| Temporary and pending-deletion files | Same cleanup worker calls `cleanupExpiredPrivateFiles`. | Same gated daily cleanup schedule; no production cleanup run was dispatched. | Temporary assets are eligible when `expires_at <= now`; `pending_deletion` assets are eligible without an additional grace period. Rows are deleted after object deletion succeeds. | Restricted cleanup DB role and object read/delete access. | No successful cleanup is verified against the current production branch. Isolated proof below passed. |
| Expired sessions | Same cleanup worker calls `auth.cleanup_expired_sessions()`. | Same gated daily cleanup schedule; no production cleanup run was dispatched. | Delete sessions with `expires_at < now`; session lifetime is a 30-day sliding window. | Execute permission on the security-definer helper is granted to the cleanup role. | No production cleanup success for this newly worker-owned operation is verified. Isolated proof below passed. |
| Old security audit rows | Same cleanup worker can call `public.cleanup_old_audit_logs()`, but hosted cleanup explicitly sets `ENABLE_AUDIT_LOG_CLEANUP=false`. | Audit purge remains disabled; no audit schedule is enabled. | Proposed 90-day retention; purge is disabled pending approval. | Execute permission on the security-definer helper is granted to the cleanup role. | No purge run; this is intentional. Isolated fixture test used a 90-day boundary only. |

Production eligibility was measured read-only immediately before this
preparation:

- Expired lost items: **0**; orphaned active lost-item assets: **0**.
- Expired temporary files: **0**.
- Pending-deletion assets: **2**, and both objects existed at the time of the
  read-only `HeadObject` checks. These are real production objects and would
  be deleted by cleanup; this change does not authorize that deletion.
- Expired sessions: **0**; unexpired sessions: **2**.
- Audit rows older than 90 days: **0**; rows within 90 days: **21**.

### Fresh read-only production preflight — 2026-12-01 13:20 UTC

The database connection was guarded by `current_database() = neondb` and
`neon.branch_id = br-calm-cake-bips8dnj`. The private-storage configuration
uses bucket `campusconnect-files`; `HeadObject` checks succeeded for both
pending-deletion objects.

| Cleanup category | Current count | Proposed production effect |
| --- | ---: | --- |
| Expired lost items | 0 | No rows to archive. |
| Active file assets attached to expired lost items | 0 | No additional objects/rows to delete after archival. |
| Expired temporary files | 0 | No objects/rows to delete. |
| Pending-deletion files | 2 | Both objects exist; neither has a live resource, lost-item, or profile URL reference. Both rows and objects are in the proposed deletion scope. |
| Expired sessions | 0 (2 unexpired) | No session deletion. |
| Audit rows older than 90 days | 0 (21 within the window) | Purge remains disabled; no audit deletion is approved. |
| Orphaned active lost-item assets | 0 | No orphan cleanup scope. |

This recount was completed in a read-only transaction at
**2026-12-01 13:20:27 UTC**. The exact proposed cleanup scope is the same two
pending-deletion rows and their two existing objects; candidate identifiers
and storage keys are intentionally omitted. This is evidence for separate
approval only, not authorization to delete. Recheck the count and references
immediately before any activation.

The production migration record
`20261130_phase09_preserve_resources_on_account_delete.sql` was absent from
the production migration table in the earlier read-only check, consistent
with the archived snapshot gap recorded in Package B. Work package C did not
apply it.

### Proposed schedules and safeguards

The merged commit `20cee1332f741555b55c474cf0ff1dc77f8e6001` adds the daily
schedules while preserving manual recovery dispatches, default-branch guards, and the shared
`campusconnect-hosted-maintenance-${{ github.repository }}` concurrency group.
`ENABLE_HOSTED_SCHEDULES` must equal the string `true` for scheduled backup,
cleanup, or freshness jobs to run; absent or different values skip scheduled
jobs. The repository Actions Variables page was checked after merge:
`ENABLE_HOSTED_SCHEDULES` is absent, so the scheduled jobs are disabled.
Manual dispatches are not gated by that variable. Production backup, cleanup,
and pruning remain paused.

Before any hosted maintenance work, both hosted maintenance workflows
verify the production S3 endpoint host and bucket against
`EXPECTED_S3_ENDPOINT_HOST` and `EXPECTED_S3_BUCKET`. These expected GitHub
variables must be set to the independently verified production target before
a maintenance run can pass its storage guard. As of the post-merge settings
check, `EXPECTED_S3_ENDPOINT_HOST` and `EXPECTED_S3_BUCKET` are also absent.
A Neon branch check alone is not treated as proof of the storage target. The
backup role remains read-only on S3; cleanup uses the separate object-delete
credential. Both use the expected production Neon branch guard.

The backup, cleanup, and freshness schedules are configured for
02:17, 03:47, and every 15 minutes respectively, in UTC. The freshness job
checks successful default-branch backup workflow runs and flags the latest
complete pair when it is older than **26 hours**. A separate workflow is
necessary because a failure-notification step inside backup cannot detect a
workflow that never starts. The maintenance jobs share a concurrency group
with `cancel-in-progress: false` and `queue: max`: jobs do not overlap, and
operator-dispatched jobs queue with scheduled jobs rather than canceling the
running one. When multiple jobs are pending, GitHub does not guarantee strict
FIFO execution order.

Workflow failure steps emit a safe Actions error annotation and summary with
the run ID/URL and retry location. This provides in-repository run visibility.
The user identified their GitHub web inbox notifications as the operator route
and confirmed receiving the simulated alert. **Alert delivery: PASS.**

The one manual simulated freshness run was [Hosted backup freshness #1](https://github.com/adityagupta000/resource_share/actions/runs/46652911711),
dispatched on `main` SHA `20cee1332f741555b55c474cf0ff1dc77f8e6001` at
2026-12-01 13:06:39 UTC with `simulate_overdue=true`. The check emitted
`SIMULATED_BACKUP_FRESHNESS_OVERDUE` and failed as designed; the safe alert
step succeeded and wrote its Actions annotation and summary. The underlying
latest successful backup was only 5.77 hours old against the 26-hour threshold,
so this result is a test alert, not a real overdue backup. The run performed
no database, storage, or Drive writes.

The `workflow_dispatch` input `simulate_overdue=true` exercises the freshness
failure path without database, storage, or Drive writes. To find and retry a
failed maintenance operation, open **Actions**, select **Hosted encrypted
backup** or **Hosted cleanup**, open the failed run and inspect the failing
step, then use **Run workflow** on the default branch. The freshness alert links
to its run and identifies the last successful backup run ID; it does not itself
rerun backup.

### Read-only Drive retention preflight — 2026-12-01

The hosted [Drive retention dry-run #3](https://github.com/adityagupta000/resource_share/actions/runs/46655202087)
ran on `main` SHA `20cee1332f741555b55c474cf0ff1dc77f8e6001` at
2026-12-01 13:19:58 UTC, completed successfully in about 17 seconds, and
reported **0 deletion candidates** for the `CampusConnectBackups` folder using
`--dry-run --min-age 30d`. No Drive deletion was performed. The job privately
enumerated retention candidates but its summary does not expose a complete
file listing or total item count. The local listing attempt was unavailable
because the local OAuth client project is no longer available; therefore this
is a retention-candidate scan, not a complete item-by-item Drive inventory.

The Package B recovery point from backup run #6
([run #46597320746](https://github.com/adityagupta000/resource_share/actions/runs/46597320746))
was captured at 2026-12-01 07:20:01.102 UTC and was about six hours old at
this scan. The current 30-day rule does **not** protect it after it ages past
30 days: `rclone delete --min-age 30d` would make both the archive and its
sidecar eligible, even if they are the only independently verified recovery
pair. The zero-candidate result reflects the pair's age, not an exemption.
The exact current Drive presence of that pair was not re-confirmed by a full
listing.

**Required before enabling backup/pruning:** use the
`PROTECTED_BACKUP_FILE` Actions variable for the exact encrypted archive
filename of the last recovery-verified pair. Both that archive and its
`.sha256` sidecar must be present in the Drive inventory and excluded by the
prune command. Update the variable only after a replacement pair passes
recovery verification. The pending change uses a shared storage-target guard,
lists Drive metadata in a private runner file, reports the exact dry-run
candidates, and fails closed if either protected file is absent or would be
pruned. Unit tests and an offline rclone fixture test passed; the change is not
effective on `main` until reviewed and merged. Until the post-merge Drive
inventory/dry-run succeeds, keep schedule activation and Drive pruning paused.

### Isolated cleanup proof

Cleanup behavior was tested against disposable Compose database
`campusconnect_workpackage_c` and private RustFS bucket
`cc-workpackage-c-bucket`; no production endpoint or credentials were used.
The initial fixtures were an expired temporary asset, unexpired temporary
survivor, active referenced asset, pending-deletion asset, and expired lost
item with an asset. Each fixture object initially matched its inventory size
and SHA-256. Test-only older and younger session/audit fixtures were also
created.

| Check | Result and observed evidence |
| --- | --- |
| First cleanup | **PASS.** Run `5af081f0-1c3a-4539-99b5-eef3e48576de` archived one lost item and removed one expired session, one older audit row, and three eligible objects/rows. |
| Survivors and archival | **PASS.** The expired lost item is archived exactly once. Active referenced and unexpired temporary assets remain with original bytes. Final state: one archived lost-item row; one valid session and one younger audit row; no eligible expired session/audit row. |
| Repeat cleanup | **PASS.** Run `c460d2f2-5244-4d94-8502-22693f4b1576` repeated the operation without duplicate archival or additional deletion. |
| Transient storage error | **PASS.** Run `343382dd-9cd6-43bb-8a2b-f9c8f20ee882` recovered from an injected S3 503 after one retry; the private-file stage was attempted twice. |
| Object deleted, DB transaction rolled back | **PASS.** Run `96ee3d9b-31b6-400c-b957-e6d2425ed325` failed safely with SQLSTATE `40001` after object deletion; the row remained. Retry `9712b1cb-ccc1-45a6-9c51-09d8694aec97` removed the stale row while tolerating the already-absent object. Final idempotency run `5bbcbb18-4767-425a-8232-bc02e1e875cd3` completed with zero deletions. |
| End-state verification | **PASS.** Bucket contains only the two expected survivors. Their rows/statuses remain `active` and `temporary`, and downloaded bytes still match original hashes. The expired temporary, expired lost-item asset, pending-delete, transient-failure, and rollback fixtures have neither rows nor objects. Exactly one lost-item archive row remains. |

The cleanup worker reports a generated run ID, safe stage/code, per-stage
counts, attempt/retry information, and elapsed time. The fault tests exercised
both transient object-store failure and the non-atomic boundary where object
deletion succeeds but the database transaction rolls back.

### Validation, rollout, and current result

| Check | Status | Result |
| --- | --- | --- |
| Read-only production schedule/pg_cron/Compose inventory | PASS | No `pg_cron` jobs or production-targeting Compose cron worker; hosted schedules are configured but skipped by the absent gate variable. |
| Production cleanup eligibility | PASS | Read-only check at 2026-12-01 13:20:27 UTC found 2 pending-deletion objects; both exist and neither has a live-record reference. No cleanup was run. Recheck before any activation. |
| Hosted Drive retention dry-run | PASS | Run [#46655202087](https://github.com/adityagupta000/resource_share/actions/runs/46655202087) on main reported 0 deletion candidates. The workflow did not expose a full Drive file listing. |
| Drive item-by-item inventory | NOT RUN | Local rclone OAuth client is unavailable; hosted dry-run #3 reported only candidate count. The new hosted inventory is pending merge and execution. |
| Retention protection for the last verified pair | PENDING PR | The 30-day prune currently makes the Package B archive and sidecar eligible after 30 days. The pending change excludes both files and is covered by unit and local rclone fixture tests; verify again with the hosted inventory before activation. |
| Isolated cleanup, retries, rollback, and survivors | PASS | Fixture behavior and end state are recorded above; two expected survivor objects remain with matching hashes. |
| Focused Jest tests | PASS | 2 suites / 9 tests for cleanup and backup freshness. |
| Changed JavaScript/TypeScript lint | PASS | ESLint completed on the changed workers and tests. |
| TypeScript typecheck | PASS | `npm run typecheck` completed successfully. |
| Workflow YAML parsing | PASS | All three workflow files parsed; each contained the expected job definition. |
| Production backup/cleanup dispatch and Drive write/prune | NOT RUN | No production workflow was dispatched; the Drive workflow was a read-only dry-run only. |
| Simulated freshness alert and inbox delivery | PASS | Run [#46652911711](https://github.com/adityagupta000/resource_share/actions/runs/46652911711) completed the forced overdue path; the safe alert step succeeded and the user confirmed receipt in the GitHub web inbox. No database, storage, or Drive writes occurred. |
| PR merge and main CI | PASS | PR #4 merged as `20cee1332f741555b55c474cf0ff1dc77f8e6001`; main CI run [#46650970765](https://github.com/adityagupta000/resource_share/actions/runs/46650970765) passed on that SHA. |
| Schedule-triggered production runs | NOT RUN | `ENABLE_HOSTED_SCHEDULES` is absent, so scheduled jobs remain disabled. No scheduled production execution is claimed. |

The branch was prepared from `main` at
`de526a1716e2d25047c30aaa4e56a9b3edbc7001`; PR #4 is now merged to
`main` at `20cee1332f741555b55c474cf0ff1dc77f8e6001`. The default branch CI
passed on the merge SHA. The default branch has not been changed since that
merge by this follow-up.
No full repository test suite was run.

### Activation and rollback runbook

Do not activate until all of these are true:

1. Review and merge the protected-pair retention change; set
   `PROTECTED_BACKUP_FILE` to
   `backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age`.
   The workflow also excludes its `.sha256` sidecar. Update the variable only
   after a replacement pair passes recovery verification.
2. Set `EXPECTED_S3_ENDPOINT_HOST` and `EXPECTED_S3_BUCKET` to the independently
   verified production storage target. Keep backup and cleanup credentials
   distinct and confirm the Neon branch guard still names
   `br-calm-cake-bips8dnj`.
3. Immediately repeat the read-only cleanup count and reference checks. If the
   scope differs from the two pending-deletion rows and two existing objects
   recorded above, stop and request approval for the changed scope.
4. Obtain explicit approval for the schedules and exactly those two pending
   deletion rows/objects. Leave `ENABLE_AUDIT_LOG_CLEANUP=false`; the 90-day
   audit purge has no approval.
5. Only after the retention change is reviewed/merged and the scope is
   approved, set `ENABLE_HOSTED_SCHEDULES=true`. This single gate enables the
   scheduled backup (02:17 UTC), cleanup (03:47 UTC), and freshness monitor.
   Observe successful `schedule` event runs on `main`; manual runs are not
   schedule proof. Until that occurs, report **configured; scheduled execution
   pending**.

Rollback to manual-only: set `ENABLE_HOSTED_SCHEDULES` to anything other than
`true` (or remove it), verify future scheduled runs are skipped, and leave
`workflow_dispatch` intact. Inspect Actions for running or queued production
jobs and deliberately cancel/stop them; changing the variable does not stop a
job already in progress. A reviewed revert may remove schedule triggers but
must preserve manual dispatch and freshness failure visibility.

The operator route is recorded as the user's GitHub web inbox, and delivery of
the simulated overdue alert passed. Current state remains `main` SHA
`20cee1332f741555b55c474cf0ff1dc77f8e6001`, CI passed on that SHA, and
`ENABLE_HOSTED_SCHEDULES` is absent. `EXPECTED_S3_ENDPOINT_HOST` and
`EXPECTED_S3_BUCKET` are also absent. Production backup, cleanup, and Drive
pruning remain undispatched.

**Work package C result: IMPLEMENTED; PRODUCTION ROLLOUT NOT COMPLETE.** The
change is merged, CI passed, isolated cleanup and focused tests passed, and
the simulated freshness alert was received. Production schedules remain
disabled. The Drive inventory is incomplete, the last verified recovery pair
needs a retention exemption, storage target guard variables are absent, and
the exact two-object cleanup scope still requires approval. Audit purge remains
disabled, and no schedule-triggered production run has occurred.
