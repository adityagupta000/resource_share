# Hosted cleanup and disaster recovery

- [Backup and recovery path](#backup-and-recovery-path) · [Status and cost estimate](#status-and-cost-estimate) · [Snapshot and privacy behavior](#snapshot-and-privacy-behavior)
- [Recovery-key handling](#recovery-key-handling) · [GitHub Actions configuration](#github-actions-configuration) · [Historical restore verification — 2026-11-28](#historical-restore-verification--2026-11-28)
- [Work package B — hosted backup #6 timed restore (2026-12-01)](#work-package-b--hosted-backup-6-timed-restore-2026-12-01) · [Work package C — scheduled maintenance preparation (2026-12-01)](#work-package-c--scheduled-maintenance-preparation-2026-12-01) · [Cleanup policy and authorization matrix — 2026-12-03](#cleanup-policy-and-authorization-matrix--2026-12-03)
- [Package C automatic cleanup verification — preparation checkpoint](#package-c-automatic-cleanup-verification--preparation-checkpoint) · [Scheduler inventory and proposed production cutover — 2026-12-03 16:29 IST](#scheduler-inventory-and-proposed-production-cutover--2026-12-03-1629-ist)

Dates, settings, and approvals below belong to the recorded run or checkpoint. Confirm the deployed workflow and its gates to determine the current schedule.

## Current repository workflow configuration

The following describes the workflow files at review base
`381ee0ea20391b1f442e1a8e08072c0b5437a604`; it is source configuration, not a
claim about live GitHub variables, Worker deployment, or production runs.

| Workflow                | Configured triggers                                                        | Source-level enablement gates                                                                                                                                                                                                                                                                               |
| ----------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosted encrypted backup | `workflow_dispatch` only; no native cron and no external-scheduler mapping | Verifies the default branch and storage target, then requires its configured secrets and variables. There is no `ENABLE_HOSTED_SCHEDULES` job condition.                                                                                                                                                    |
| Hosted cleanup          | `workflow_dispatch` and `47 3 * * *` UTC                                   | Scheduled runs require `ENABLE_HOSTED_SCHEDULES=true`, `ENABLE_HOSTED_CLEANUP=true`, and `HOSTED_SCHEDULER_MODE` other than `external`. Direct manual runs require `ENABLE_HOSTED_CLEANUP=true` and `confirm_full_scope=true`. External dispatches require both gates and `HOSTED_SCHEDULER_MODE=external`. |
| Hosted backup freshness | `workflow_dispatch` and `*/15 * * * *` UTC                                 | Scheduled runs require `ENABLE_HOSTED_SCHEDULES=true` and scheduler mode other than `external`. Direct manual runs do not require that schedule gate; external dispatches require the gate and external mode. This workflow reads Drive inventory and does not write database, storage, or Drive data.      |

The tracked Cloudflare Worker defaults to `SCHEDULER_MODE=probe` with an
offset probe cron, not a production dispatch mode. Repository files establish
the triggers and conditions above, but do not reveal current GitHub variable
values, deployed Worker settings, or whether any hosted job ran. Verify those
separately before rollout or operational action.

## Failure boundaries and an isolated recovery drill

Inventory-based snapshot backup verifies the rows/objects it lists. It does
not prove there are no extra untracked objects in storage; those bytes are
omitted. A listed missing object, size mismatch or hash mismatch fails the
set rather than publishing a complete recoverable pair. Online snapshots
coordinate PostgreSQL dump/inventory, not a cross-system atomic snapshot of
mutable storage. Shared backup/cleanup concurrency reduces one source of
races but does not stop user deletion or every external writer. Local writer
pause is an operator assertion about all writers, not a global lock.

To rehearse recovery, use a newly provisioned isolated Compose project and
synthetic uploads. Create a paired set using the documented manual backup
entry point, with only that project's writers paused and no external writers.
Keep the SQL archive, object archive and manifest together. For an encrypted
hosted-format rehearsal, use a disposable age key/recipient and private scratch
directory; verify ciphertext sidecar, decrypt locally, then verify both inner
archive SHA-256 values and every listed restored object using
`scripts/verify-backup-objects.js`. Never copy a production key into a fixture.

`scripts/restore-backup.sh <manifest> <new-project> <private-env-file>` checks
archive names/checksums and refuses an existing target's containers, volumes
or network. It restores into new resources, reconciles bootstrap/tracking and
verifies object inventory before application use. This is a Bash script;
Windows operators need a suitable Bash environment and Docker, not native
PowerShell interpretation. Its Windows Bash path compatibility is not
established for every setup. Record shell/version and resolve path handling
in an isolated fixture before relying on it operationally.

After restore, verify migration readiness and expected rows, auth/session
behavior, owner file SHA-256, signed-out denial and unrelated temporary-file
denial. Staff action credentials are excluded intentionally; reenroll active
staff through the masked CLI. Preserve failure logs without credentials;
leave a failed target stopped and investigate instead of reusing partial state.
Use a new target on retry. Remove only positively identified disposable
resources after preserving results; keep recovery archives off-host.

Record UTC drill start/end, archive retrieval/decryption/restore/application
check boundaries and hardware/data size. The historical
[restore record](RESTORE_EVIDENCE.md#measurement-provenance-and-interpretation)
separates script time from complete drill time and lists unverified production
RTO/RPO/freshness. This documentation verification did not execute a new
production restore or dispatch hosted jobs. Mocked backup/package/object tests
and current isolated SQL/storage tests are narrower evidence than a full new
off-host recovery drill.

## Backup and recovery path

```mermaid
flowchart TD
    S["Read-only PostgreSQL snapshot"] --> SQL["Database dump from snapshot"]
    S --> I["Private-object inventory from snapshot"]
    I --> V["Verify object size and SHA-256"]
    SQL --> P["Pair dump, object archive and manifest"]
    V --> P
    P --> E["Encrypt with age"]
    E --> D["Copy ciphertext and checksum to Drive"]
```

| Operational record                                              | Scope                                                      |
| --------------------------------------------------------------- | ---------------------------------------------------------- |
| [Historical restore evidence](RESTORE_EVIDENCE.md)              | November restore and December 1 timed restore              |
| [Scheduler trials and rollback evidence](SCHEDULER_EVIDENCE.md) | December 1–2 preflights, timer correlation and rollback    |
| [Cleanup policy and cutover decisions](CLEANUP_POLICY.md)       | December 3 eligibility, authorization and proposed cutover |

## Status and cost estimate

Historical activation snapshot: work package C scheduling merged to `main` as
`20cee1332f741555b55c474cf0ff1dc77f8e6001`; PR #5 added recovery-pair
protection and the hosted Drive inventory, merging as
`c9257723d919d7c65f015a56945827eb7b124016`. At the December 1, 2026 checkpoint,
`ENABLE_HOSTED_SCHEDULES=true` was reported saved and confirmed at 15:11:22
UTC; the exact save timestamp was not exposed. The first scheduled backup and
cleanup events were still missing as of December 2 10:47 IST. Later dated
entries record skipped schedule events and one correlated one-time backup.
Those are historical observations, not current schedule or production-run
evidence. The source configuration for this review is listed above; live
variables and runs were not queried.

At the December 3, 2026 checkpoint, the production cleanup workflow did not
yet have the `confirm_full_scope` guard; the unmerged-change statements in the
historical entries refer to that revision. The reviewed source now includes
`ENABLE_HOSTED_CLEANUP` and the full-scope confirmation required for direct
manual cleanup. Audit-log purge remains explicitly disabled in the workflow.
Backup and cleanup use a shared non-cancelling concurrency group; freshness
uses a separate group.

The one-shot hosted cleanup command is `npm run db:cleanup:neon:once`. It uses
the direct database endpoint, the restricted cron role, and the ignored Neon
configuration files; it drains every eligible private-file batch, retries
transient failures, and exits nonzero if it cannot finish.

The initial planning measurement reported **9,953,280 bytes (about 9.5 MiB)**
of database storage and zero private objects. Treat these as historical
baseline values, not the current inventory or a measured compressed backup: a
PostgreSQL logical dump can differ in size from relation storage, and the
object portion grows with uploads. Recheck storage and free quota before
enabling backups. The earlier 300 MiB/1 GiB planning allowances were unverified capacity estimates and are not operational recommendations. Re-measure actual compressed paired-set sizes, object inventory, retention exclusions and destination free quota. As an illustrative arithmetic example only, 50 MiB repeated in 30 full copies is 1,500 MiB = 1.46484375 GiB before compression/overhead; this is not measured project usage.

Google accounts provide up to **15 GB shared across Drive, Gmail, and Photos**;
the available destination capacity is subject to your account's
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

The SQL archive includes `auth.account_access`, including suspension state.
The backup login has read-only access to this table; it cannot change
suspensions or invoke administrator actions. Restoring the SQL archive
therefore preserves suspension state.

The SQL archive deliberately excludes `auth.staff_action_credentials`; the
restricted backup login cannot lock or read that table. Restore bootstrapping
recreates it empty and verifies that the migration tracker and table agree.
Before staff can make privileged changes after a restore, an operator must
reenroll each active administrator and moderator using the masked
`scripts/staff-action-password.js enroll` command documented in
[staff action-password operations](security/staff-action-passwords.md).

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
| `DB_ADMIN_ACTIONS_PASSWORD`                              | Password for the dedicated admin-action function role           |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`                  | Private object-storage location                                 |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`               | Cleanup credential with object write/delete scope               |
| `S3_BACKUP_ACCESS_KEY_ID`, `S3_BACKUP_SECRET_ACCESS_KEY` | Backup credential with read-only object scope                   |
| `RCLONE_CONFIG`                                          | rclone Google Drive OAuth configuration; keep private           |

Repository **Settings → Secrets and variables → Actions → Variables**:

| Variable                                          | Purpose                                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_AGE_RECIPIENT`                            | Public age recipient, never the private key                                                                                           |
| `EXPECTED_NEON_BRANCH_ID`                         | Guard requiring the intended Neon branch                                                                                              |
| `EXPECTED_S3_ENDPOINT_HOST`, `EXPECTED_S3_BUCKET` | Independent storage target guard; set to the verified production endpoint and bucket                                                  |
| `PROTECTED_BACKUP_FILE`                           | Exact encrypted archive filename for the last recovery-verified pair; the workflow excludes it and its `.sha256` sidecar from pruning |
| `ENABLE_HOSTED_SCHEDULES`                         | Historical value was true at the recorded checkpoint; current value unverified                                                        |
| `RCLONE_REMOTE`                                   | Name of the Google Drive remote in the rclone configuration                                                                           |

GitHub documents repository [Actions secrets and
variables](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).
The December 1–3 records below preserve the settings and approvals observed at
those checkpoints. They do not establish current hosted variable values or
deployment state. At the reviewed source revision, backup has no scheduled
trigger, cleanup and freshness have the triggers and gates listed above, and
the Worker default is probe-only. A manual backup can still read production
data, write encrypted backup files to Drive, and permanently prune old Drive
files; this is an operational capability, not authorization to run it.
Recovery remains possible without Neon or GitHub by using the separately held
age private key to decrypt a retrieved copy.

Use the direct endpoint and restricted Neon roles; do not put pooled application
credentials in the backup or cleanup secrets. Storage credentials are
branch-scoped by Neon, so use credentials restricted to the disposable test
branch. The backup workflow requires only object reads. Cleanup requires object
deletion. The future restore test needs separate write credentials for its
disposable target bucket.

## Historical restore verification — 2026-11-28

[Read the complete record](RESTORE_EVIDENCE.md#historical-restore-verification--2026-11-28).

## Work package B — hosted backup #6 timed restore (2026-12-01)

[Read the complete record](RESTORE_EVIDENCE.md#work-package-b--hosted-backup-6-timed-restore-2026-12-01).

<a id="source-archive-and-integrity"></a>

[Source archive and integrity](RESTORE_EVIDENCE.md#source-archive-and-integrity)

<a id="timed-isolated-restore-and-migration-reconciliation"></a>

[Timed isolated restore and migration reconciliation](RESTORE_EVIDENCE.md#timed-isolated-restore-and-migration-reconciliation)

<a id="restored-object-and-application-access-checks"></a>

[Restored object and application access checks](RESTORE_EVIDENCE.md#restored-object-and-application-access-checks)

## Work package C — scheduled maintenance preparation (2026-12-01)

[Read the complete record](SCHEDULER_EVIDENCE.md#work-package-c--scheduled-maintenance-preparation-2026-12-01).

<a id="production-inventory--read-only"></a>

[Production inventory — read-only](SCHEDULER_EVIDENCE.md#production-inventory--read-only)

<a id="fresh-pre-activation-production-preflight--2026-12-01-1444-utc"></a>

[Fresh pre-activation production preflight — 2026-12-01 14:44 UTC](SCHEDULER_EVIDENCE.md#fresh-pre-activation-production-preflight--2026-12-01-1444-utc)

<a id="final-pre-activation-production-preflight--2026-12-01-1505-utc"></a>

[Final pre-activation production preflight — 2026-12-01 15:05 UTC](SCHEDULER_EVIDENCE.md#final-pre-activation-production-preflight--2026-12-01-1505-utc)

<a id="scheduled-run-follow-up--2026-12-02-043042-utc-1000-ist"></a>

[Scheduled-run follow-up — 2026-12-02 04:30:42 UTC (10:00 IST)](SCHEDULER_EVIDENCE.md#scheduled-run-follow-up--2026-12-02-043042-utc-1000-ist)

<a id="follow-up-checks--2026-12-02-1015-ist"></a>

[Follow-up checks — 2026-12-02 10:15 IST](SCHEDULER_EVIDENCE.md#follow-up-checks--2026-12-02-1015-ist)

<a id="temporary-repository-schedule-probe--2026-12-02-10361047-ist"></a>

[Temporary repository schedule probe — 2026-12-02 10:36–10:47 IST](SCHEDULER_EVIDENCE.md#temporary-repository-schedule-probe--2026-12-02-10361047-ist)

<a id="offset-cron-probe--2026-12-02-10581209-ist"></a>

[Offset-cron probe — 2026-12-02 10:58–12:09 IST](SCHEDULER_EVIDENCE.md#offset-cron-probe--2026-12-02-10581209-ist)

<a id="proposed-schedules-and-safeguards"></a>

[Proposed schedules and safeguards](SCHEDULER_EVIDENCE.md#proposed-schedules-and-safeguards)

<a id="read-only-drive-inventory-and-retention-preflight--2026-12-01"></a>

[Read-only Drive inventory and retention preflight — 2026-12-01](SCHEDULER_EVIDENCE.md#read-only-drive-inventory-and-retention-preflight--2026-12-01)

<a id="isolated-cleanup-proof"></a>

[Isolated cleanup proof](SCHEDULER_EVIDENCE.md#isolated-cleanup-proof)

<a id="validation-rollout-and-current-result"></a>

[Validation, rollout, and current result](SCHEDULER_EVIDENCE.md#validation-rollout-and-current-result)

<a id="activation-record-and-rollback-runbook"></a>

[Activation record and rollback runbook](SCHEDULER_EVIDENCE.md#activation-record-and-rollback-runbook)

<a id="package-c-pre-cutover-read-only-recheck--2026-12-02-1227-utc"></a>

[Package C pre-cutover read-only recheck — 2026-12-02 12:27 UTC](SCHEDULER_EVIDENCE.md#package-c-pre-cutover-read-only-recheck--2026-12-02-1227-utc)

<a id="drive-pair-freshness-implementation--2026-12-02"></a>

[Drive-pair freshness implementation — 2026-12-02](SCHEDULER_EVIDENCE.md#drive-pair-freshness-implementation--2026-12-02)

<a id="one-time-automatic-backup-test--2026-12-02"></a>

[One-time automatic backup test — 2026-12-02](SCHEDULER_EVIDENCE.md#one-time-automatic-backup-test--2026-12-02)

## Cleanup policy and authorization matrix — 2026-12-03

[Read the complete record](CLEANUP_POLICY.md#cleanup-policy-and-authorization-matrix--2026-12-03).

<a id="approval-chronology-and-trigger-boundaries"></a>

[Approval chronology and trigger boundaries](CLEANUP_POLICY.md#approval-chronology-and-trigger-boundaries)

<a id="eligible-categories-retention-and-approval"></a>

[Eligible categories, retention, and approval](CLEANUP_POLICY.md#eligible-categories-retention-and-approval)

## Package C automatic cleanup verification — preparation checkpoint

[Read the complete record](CLEANUP_POLICY.md#package-c-automatic-cleanup-verification--preparation-checkpoint).

<a id="scheduler-current-run-evidence-and-scope-gate--2026-12-03-1522-ist"></a>

[Scheduler, current run evidence, and scope gate — 2026-12-03 15:22 IST](CLEANUP_POLICY.md#scheduler-current-run-evidence-and-scope-gate--2026-12-03-1522-ist)

<a id="operational-scope-and-execution-status--2026-12-03-1619-ist"></a>

[Operational scope and execution status — 2026-12-03 16:19 IST](CLEANUP_POLICY.md#operational-scope-and-execution-status--2026-12-03-1619-ist)

## Scheduler inventory and proposed production cutover — 2026-12-03 16:29 IST

[Read the complete record](CLEANUP_POLICY.md#scheduler-inventory-and-proposed-production-cutover--2026-12-03-1629-ist).

<a id="current-implementation-and-observed-state"></a>

[Current implementation and observed state](CLEANUP_POLICY.md#current-implementation-and-observed-state)

<a id="prepared-scheduler-configuration-cloudflare-cleanupfreshness-manual-backup"></a>

[Prepared scheduler configuration: Cloudflare cleanup/freshness, manual backup](CLEANUP_POLICY.md#prepared-scheduler-configuration-cloudflare-cleanupfreshness-manual-backup)

<a id="cutover-proof-and-rollback-gates"></a>

[Cutover, proof, and rollback gates](CLEANUP_POLICY.md#cutover-proof-and-rollback-gates)

## CI and operational workflow inventory

Checked against tracked YAML at source base `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`. CI runs on pull requests and pushes to main; an ordinary feature-branch push has no CI trigger. The verify job installs locked dependencies, audits, typechecks/lints, runs coverage Jest, auth runtime and scheduler tests, builds, runs eight required real PostgreSQL suites, verifies their report and validates Compose. It uploads generated Jest reports even after failure and tears down the disposable DB. Full Playwright and supplemental TLS/token-digest runs remain separate local gates. This repository does not establish an automatic production deployment from verify success.

| Source                                                                                                          | Name                           | Referenced Actions secrets/variables (names only)                                                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [.github/workflows/ci.yml](../.github/workflows/ci.yml)                                                         | CI                             | No external secrets/variables referenced                                                                                                                                                                                                                                            |
| [.github/workflows/hosted-backup-freshness.yml](../.github/workflows/hosted-backup-freshness.yml)               | Hosted backup freshness        | ENABLE_HOSTED_SCHEDULES, HOSTED_SCHEDULER_MODE, RCLONE_CONFIG, RCLONE_REMOTE                                                                                                                                                                                                        |
| [.github/workflows/hosted-backup.yml](../.github/workflows/hosted-backup.yml)                                   | Hosted encrypted backup        | BACKUP_AGE_RECIPIENT, DATABASE_DIRECT_URL, DB_BACKUP_PASSWORD, EXPECTED_NEON_BRANCH_ID, EXPECTED_S3_BUCKET, EXPECTED_S3_ENDPOINT_HOST, PROTECTED_BACKUP_FILE, RCLONE_CONFIG, RCLONE_REMOTE, S3_BACKUP_ACCESS_KEY_ID, S3_BACKUP_SECRET_ACCESS_KEY, S3_BUCKET, S3_ENDPOINT, S3_REGION |
| [.github/workflows/hosted-cleanup.yml](../.github/workflows/hosted-cleanup.yml)                                 | Hosted cleanup                 | DATABASE_DIRECT_URL, DB_CRON_PASSWORD, ENABLE_HOSTED_CLEANUP, ENABLE_HOSTED_SCHEDULES, EXPECTED_NEON_BRANCH_ID, EXPECTED_S3_BUCKET, EXPECTED_S3_ENDPOINT_HOST, HOSTED_SCHEDULER_MODE, S3_ACCESS_KEY_ID, S3_BUCKET, S3_ENDPOINT, S3_REGION, S3_SECRET_ACCESS_KEY                     |
| [.github/workflows/hosted-drive-retention-dry-run.yml](../.github/workflows/hosted-drive-retention-dry-run.yml) | Hosted Drive retention dry-run | PROTECTED_BACKUP_FILE, RCLONE_CONFIG, RCLONE_REMOTE                                                                                                                                                                                                                                 |
| [.github/workflows/hosted-pg-dump-diagnostic.yml](../.github/workflows/hosted-pg-dump-diagnostic.yml)           | Hosted pg_dump diagnostic      | BACKUP_AGE_RECIPIENT, DATABASE_DIRECT_URL, DB_BACKUP_PASSWORD, EXPECTED_NEON_BRANCH_ID                                                                                                                                                                                              |
| [.github/workflows/hosted-scheduler-probe.yml](../.github/workflows/hosted-scheduler-probe.yml)                 | Hosted scheduler probe         | No external secrets/variables referenced                                                                                                                                                                                                                                            |

Backup/freshness/cleanup triggers and mode gates are in the current configuration table above. The retention dry-run is a read-only operator workflow, dump diagnostic is a separately guarded operator diagnostic, and scheduler probe prints safe event/time/SHA without production credentials. Consult each linked YAML for its dispatch input/default-branch checks. Worker secrets are documented in [external scheduling](../external-scheduler/README.md); they are not database/storage credentials. Runtime deployment secrets remain server-only.

A successful CI verify does not prove live Render environment values, Neon migration state, object bucket policy, ingress sanitization, replica count, actual traffic or recovery readiness. A job can succeed, fail, remain pending, skip at its condition, be cancelled, or not trigger at all; none of the latter states is a pass. Historical skipped backup-freshness checks preserve uncertainty. No hosted workflow was dispatched for this documentation verification.
