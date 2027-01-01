# Scheduler trials and rollback evidence

**Historical operational record:** the observations and variable reports below
are dated December 1–3, 2026 and apply only to the revisions and hosted state
identified in each entry. They do not establish current production settings or
execution. The review base is
`381ee0ea20391b1f442e1a8e08072c0b5437a604`; its configured workflow triggers
and gates are summarized in
[disaster recovery](DISASTER_RECOVERY.md#current-repository-workflow-configuration).
No live GitHub variables, Render deployment, or production run was checked for
this review.

Current use: consult [workflow configuration](DISASTER_RECOVERY.md#current-repository-workflow-configuration)
and [external scheduler](../external-scheduler/README.md) before operating.
The historical tables retain reported UTC/IST timestamps, run URLs, SHA and
outcomes. UTC→IST adds 5 hours 30 minutes; elapsed durations use instants in
one timezone, not subtraction of differently labelled clock times. Where raw
logs or a numerical derivation were not recorded, these are historical
reported results rather than newly reproduced observations. No missing or
skipped job proves freshness or cleanup effects. Earlier workflow-run-age
proxies and later Drive-pair age checks are separate methods; neither verifies
archive contents without checksum/decryption/manifest checks.

- [Work package C — scheduled maintenance preparation (2026-12-01)](#work-package-c--scheduled-maintenance-preparation-2026-12-01)

[Hosted cleanup and disaster recovery](DISASTER_RECOVERY.md)

## Find a checkpoint

| Recorded procedure or observation                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------- |
| [Production inventory — read-only](#production-inventory--read-only)                                                                |
| [Fresh pre-activation production preflight — 2026-12-01 14:44 UTC](#fresh-pre-activation-production-preflight--2026-12-01-1444-utc) |
| [Final pre-activation production preflight — 2026-12-01 15:05 UTC](#final-pre-activation-production-preflight--2026-12-01-1505-utc) |
| [Scheduled-run follow-up — 2026-12-02 04:30:42 UTC (10:00 IST)](#scheduled-run-follow-up--2026-12-02-043042-utc-1000-ist)           |
| [Follow-up checks — 2026-12-02 10:15 IST](#follow-up-checks--2026-12-02-1015-ist)                                                   |
| [Temporary repository schedule probe — 2026-12-02 10:36–10:47 IST](#temporary-repository-schedule-probe--2026-12-02-10361047-ist)   |
| [Offset-cron probe — 2026-12-02 10:58–12:09 IST](#offset-cron-probe--2026-12-02-10581209-ist)                                       |
| [Proposed schedules and safeguards](#proposed-schedules-and-safeguards)                                                             |
| [Read-only Drive inventory and retention preflight — 2026-12-01](#read-only-drive-inventory-and-retention-preflight--2026-12-01)    |
| [Isolated cleanup proof](#isolated-cleanup-proof)                                                                                   |
| [Validation, rollout, and current result](#validation-rollout-and-current-result)                                                   |
| [Activation record and rollback runbook](#activation-record-and-rollback-runbook)                                                   |
| [Package C pre-cutover read-only recheck — 2026-12-02 12:27 UTC](#package-c-pre-cutover-read-only-recheck--2026-12-02-1227-utc)     |
| [Drive-pair freshness implementation — 2026-12-02](#drive-pair-freshness-implementation--2026-12-02)                                |
| [One-time automatic backup test — 2026-12-02](#one-time-automatic-backup-test--2026-12-02)                                          |

## Work package C — scheduled maintenance preparation (2026-12-01)

### Production inventory — read-only

The following inventory was collected without invoking production cleanup,
changing a schedule, writing to Drive, or pruning backups. Production was
`neondb` on Neon branch `<verified-production-branch>`. The last verified hosted
backup was run #6 on source SHA
`433ae72ee435c87c819203fbf84de968665df0f0`; see the run URL in Package B.
Its storage destination was separately listed read-only and contained six
objects in `campusconnect-files`. `pg_cron` was not installed, `cron.job` did
not exist, and no Compose cron container was running. The Compose cron
configuration targets its own `db` service, not production.

| Operation                            | Owner and actual invocation                                                                                                                                                    | UTC schedule / timezone                                                                                                                                                                                                                                | Rule                                                                                                                                                                                | Permissions                                                                         | Last known success                                                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encrypted backup and Drive retention | Hosted encrypted backup workflow invokes the snapshot worker, packages/encrypts the pair, uploads both files, then prunes the dedicated Drive folder.                          | Daily `17 2 * * *` UTC (07:47 IST) remains configured on `main`; the Dec 2 native `schedule` event was missing as of 10:47 IST. Manual dispatch remains available.                                                                                     | Retain 30 days; older Drive files are permanently removed (`--drive-use-trash=false`).                                                                                              | Read-only database and bucket credentials; Drive write and permanent-delete access. | Backup #7 succeeded on 2026-12-02 at 14:30:21 UTC after a Cloudflare Cron invocation; see the verified test evidence below.                                     |
| Expired lost items                   | Hosted/Compose cleanup worker explicitly invokes `public.cleanup_expired_items()`; defining the SQL function alone did not schedule it.                                        | Daily `47 3 * * *` UTC (09:17 IST) is configured on `main`; the latest observed `schedule` event (#47025599162) was skipped and started before the configured cron time. Production `main` still permits manual dispatch without per-run confirmation. | Lost items expire 7 days after creation; claimed items expire 24 hours after claim. The worker archives expired rows, then queues their assets for deletion.                        | Restricted cleanup DB role plus private-storage object delete permission.           | No successful cleanup is verified against the current production branch. Historical hosted cleanup #1 targeted a different branch. Isolated proof below passed. |
| Temporary and pending-deletion files | Same cleanup worker calls `cleanupExpiredPrivateFiles`.                                                                                                                        | Same configured daily cleanup schedule; no scheduled event or production cleanup execution was observed by 10:47 IST.                                                                                                                                  | Temporary assets are eligible when `expires_at <= now`; `pending_deletion` assets are eligible without an additional grace period. Rows are deleted after object deletion succeeds. | Restricted cleanup DB role and object read/delete access.                           | No successful cleanup is verified against the current production branch. Isolated proof below passed.                                                           |
| Expired sessions                     | Same cleanup worker calls `auth.cleanup_expired_sessions()`.                                                                                                                   | Same configured daily cleanup schedule; no scheduled event or production cleanup execution was observed by 10:47 IST.                                                                                                                                  | Delete sessions with `expires_at < now`; session lifetime is fixed from JWT issuance (`JWT_EXPIRY` defaults to 30 days); activity does not extend it.                               | Execute permission on the security-definer helper is granted to the cleanup role.   | No production cleanup success for this newly worker-owned operation is verified. Isolated proof below passed.                                                   |
| Old security audit rows              | Same cleanup worker can call `public.cleanup_old_audit_logs()`, but hosted cleanup explicitly sets `ENABLE_AUDIT_LOG_CLEANUP=false`; the worker defaults the gate to disabled. | Audit purge remains disabled. The hosted cleanup workflow has a separate daily schedule configured, but schedule delivery is tracked separately and does not enable this stage.                                                                        | Proposed 90-day retention; purge is disabled pending owner approval (the runbook does not name the policy owner).                                                                   | Execute permission on the security-definer helper is granted to the cleanup role.   | No purge run; this is intentional. Isolated fixture test used a 90-day boundary only.                                                                           |

An earlier read-only eligibility check before this preparation found the
following baseline. It is superseded by the fresh pre-activation check below:

- Expired lost items: **0**; orphaned active lost-item assets: **0**.
- Expired temporary files: **0**.
- Pending-deletion assets: **2**, and both objects existed at the time of the
  read-only `HeadObject` checks. These are real production objects and would
  be deleted by cleanup; this change does not authorize that deletion.
- Expired sessions: **0**; unexpired sessions: **2**.
- Audit rows older than 90 days: **0**; rows within 90 days: **21**.

### Fresh pre-activation production preflight — 2026-12-01 14:44 UTC

After the dated operational authorization covered the broader recurring cleanup policy, a repeatable-read,
read-only transaction completed at **2026-12-01 14:44:20.473 UTC** using
`campusconnect_backup_login`. It verified
`current_database() = neondb` and
`neon.branch_id = <verified-production-branch>`. The storage target was verified
independently as endpoint host
`<verified-production-storage-host>` and bucket
`campusconnect-files`. Read-only `HeadObject` checks succeeded for each
pending-deletion object. No cleanup function or workflow was run.

| Cleanup category                                  |            Current count | Proposed production effect                                                                                                                                 |
| ------------------------------------------------- | -----------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expired lost items                                |                        0 | No rows currently eligible for archival.                                                                                                                   |
| Active file assets attached to expired lost items |                        0 | No associated objects/rows currently eligible after archival.                                                                                              |
| Expired temporary files                           |                        0 | No objects/rows currently eligible for deletion.                                                                                                           |
| Pending-deletion files                            |                        2 | Both objects exist; neither row has a live resource, unexpired lost-item, or profile reference. These are the only current object/row deletion candidates. |
| Orphaned active lost-item assets                  |                        0 | No orphan assets currently eligible to be queued.                                                                                                          |
| Expired sessions                                  |          0 (2 unexpired) | No session currently eligible for deletion.                                                                                                                |
| Audit rows older than 90 days                     | 0 (21 within the window) | Purge remains disabled; no audit deletion is approved.                                                                                                     |

The current eligible scope is exactly two pending-deletion rows and their two
existing objects; candidate identifiers and storage keys are intentionally
omitted. This is read-only evidence and no deletion occurred.

### Final pre-activation production preflight — 2026-12-01 15:05 UTC

The repeatable-read, read-only preflight completed at **2026-12-01
15:05:55.123 UTC**, immediately before activating the schedule gate. It
reconfirmed `neondb` on branch `<verified-production-branch>` and the independent
storage target `<verified-production-storage-host>`
with bucket `campusconnect-files`. Counts and object checks matched the
approved 14:44 preflight: 0 expired lost items, 0 associated active lost-item
assets, 0 expired temporary files, 2 pending-deletion rows/objects (both
present and unreferenced), 0 orphaned active lost-item assets, 0 expired
sessions (2 unexpired), and 0 audit rows older than 90 days (21 within the
window). No cleanup function or workflow ran; no scope change was found.

### Scheduled-run follow-up — 2026-12-02 04:30:42 UTC (10:00 IST)

The GitHub Actions run list was checked on the current default branch, `main`
(SHA `b310c1e0885ae4cbfdfe1bc4225bfa3092ea7e5a`), with `event=schedule`:

- Hosted encrypted backup: **missing**; zero schedule-triggered runs.
- Hosted cleanup: **missing**; zero schedule-triggered runs.
- Hosted backup freshness: **missing**; zero schedule-triggered runs.

These are absent schedule events, not runs with skipped maintenance jobs; no
run or job record exists to inspect. All three workflows report `active`. The
current `main` files retain cron `17 2 * * *`, `47 3 * * *`, and
`*/15 * * * *`, respectively. `ENABLE_HOSTED_SCHEDULES=true` was rechecked in
repository Actions variables. The cleanup workflow still sets
`ENABLE_AUDIT_LOG_CLEANUP=false`.

The latest commits affecting the backup and cleanup workflow files are
`c4c47206dc3884ad1691c3aa607dfdbc51641519`; the freshness workflow was added
by `b6923a4d24c1c48b007a849f270a7488adcd2d1a`. GitHub attributes all three to
the active `adityagupta000` account, which was authenticated to repository
settings during this check.

The public [GitHub Status incident feed](https://www.githubstatus.com/api/v2/incidents.json)
lists no Actions incident overlapping the scheduled window (2026-12-02
02:17–03:47 UTC). Its latest listed Actions incident was resolved on
2026-11-29 at 03:48 UTC, outside that window. The feed's `updated_at` was
2026-12-02 01:44 UTC, before the window, so this does not establish why the
schedule events were absent.

The last successful hosted Drive inventory remains run
[#46665873953](https://github.com/adityagupta000/resource_share/actions/runs/46665873953)
from 2026-12-01 14:18:28 UTC; it showed the protected Package B archive and
sidecar and zero retention candidates at that time. A current local Drive
listing could not be completed: the local rclone remote alias differs from
the repository's `RCLONE_REMOTE`, and the local Google Drive configuration
returned HTTP 403 because its associated Google API project was deleted. The
Drive browser required sign-in. Therefore current presence of the protected
pair is **not verified**; no Drive write or prune was attempted.

The last production cleanup eligibility and `HeadObject` checks remain the
2026-12-01 15:05:55.123 UTC pre-activation preflight, which found two
pending-deletion rows and their two present, unreferenced objects, with no
other eligible cleanup work. The database client has no configured connection
for a current read-only production check. Since no scheduled cleanup event
exists, there are no workflow results proving whether those rows or objects
have changed since preflight. Current state of both pairs and active references
is **not verified**.

### Follow-up checks — 2026-12-02 10:15 IST

The three workflow run lists were rechecked on `main` with `event=schedule`;
each returned zero runs. Thus the backup and cleanup events expected at
07:47 and 09:17 IST on December 2 and the freshness monitor's scheduled events
remained absent at this check. The next expected daily runs are backup at
2026-12-03 02:17 UTC (07:47 IST) and cleanup at 03:47 UTC (09:17 IST); the
freshness monitor's next cron tick is 10:30 IST on December 2.

The local Drive check succeeded using
`<private-rclone-configuration>` and remote
`campusconnect-drive`. A read-only listing of `CampusConnectBackups` confirmed
the protected Package B archive (3,049,805 bytes) and sidecar (146 bytes),
both with the expected names. The earlier 403 came from the separate global
rclone configuration; the specified production configuration returned no 403.
No Drive write or prune was performed.

A read-only transaction against `neondb` on branch `<verified-production-branch>`
queried the pending-deletion inventory. It found two pending rows; both
corresponding objects returned successful `HeadObject` results and matched
their database sizes. Neither row had a resource/lost-item parent foreign key
or a live resource/lost-item URL reference. Only aggregate results were
recorded; row identifiers and storage keys remain private. Counts and
eligibility match the December 1 preflight, but because those identifiers were
not retained in the runbook, this check does not establish row-by-row identity
with the two preflight pairs.

### Temporary repository schedule probe — 2026-12-02 10:36–10:47 IST

Because backup, cleanup, and freshness all lacked `schedule` runs, a
temporary workflow was pushed to `main` as commit
[`d0f8aed`](https://github.com/adityagupta000/resource_share/commit/d0f8aed).
It used cron `*/5 * * * *`, had GitHub Actions state `active`, requested
`permissions: {}`, and contained no checkout, secrets, or production
connections. Its sole step was limited to printing event type, UTC timestamp,
and commit SHA.

The workflow was active from 10:36:13 IST through the removal commit at
10:47:44 IST. At least the 10:40 and 10:45 IST cron ticks passed, but the
`event=schedule` run list remained empty; no run URL or output exists. This
supports a repository-level schedule-delivery/eligibility problem rather than
a problem specific to the maintenance workflows. It does not by itself
identify whether the underlying cause is GitHub's scheduler or a repository
setting. The temporary workflow was removed and the removal pushed to `main`
in commit `2e4dbd5`. No production setting or schedule was changed.

### Offset-cron probe — 2026-12-02 10:58–12:09 IST

The read-only probe was restored by the repository maintainer, on `main` as commit
[`95b2095`](https://github.com/adityagupta000/resource_share/commit/95b2095)
at 10:58:04 IST. Its cron was changed to `3,13,23,33,43,53 * * * *`, an
offset ten-minute schedule. It requested no token permissions and printed
only event type, UTC timestamp, and commit SHA.

The one-hour observation began at 10:58:12 IST and ended at 11:58:37 IST.
The `event=schedule` run list was empty at checks after the 11:03, 11:13,
11:23, 11:33, 11:43, and 11:53 ticks and at the end of the observation. A
repository-wide scheduled-run query after removal at 12:09 also returned zero.
No probe run URL or output exists. The probe was removed from `main` by commit
[`42a2862`](https://github.com/adityagupta000/resource_share/commit/42a2862)
at 12:09:32 IST. No production cron expression, gate, or workflow was changed.

The probe and all three production schedules have now failed to produce a
visible scheduled run. Stop changing cron expressions. The following evidence
is prepared for GitHub Support; it is not a claim that the cause has been
confirmed:

- Default branch `main`; offset probe commit SHA
  `95b2095f4924cb74c73c7a93045bb24906c9e1b0`; probe removed by
  `42a286206580c57b28f74743fd91ec8bf346901b`.
- `.github/workflows/hosted-backup.yml`: expected `schedule` run
  2026-12-02 02:17 UTC; absent at checks through 10:47 IST.
- `.github/workflows/hosted-cleanup.yml`: expected `schedule` run
  2026-12-02 03:47 UTC; absent at checks through 10:47 IST.
- `.github/workflows/hosted-backup-freshness.yml`: cron `*/15 * * * *`;
  no visible `schedule` run through 10:47 IST.
- `.github/workflows/temporary-schedule-probe.yml`: cron
  `3,13,23,33,43,53 * * * *`; no visible `schedule` runs during the
  one-hour observation or in the post-removal repository-wide query.
- The latest repository-wide `main` query after probe removal, at
  2026-12-02 12:09 IST, returned zero `schedule` runs.

If timely automation is preferred over native GitHub cron, the proposed
alternative is an independent timer that calls the existing backup, cleanup,
and freshness `workflow_dispatch` endpoints on `main`. Before dispatching, it
must read and require `ENABLE_HOSTED_SCHEDULES=true` so the existing kill
switch remains effective. Keep the existing default-branch, expected Neon
branch, storage-target, distinct-credential, and shared-concurrency guards.
Use a narrowly scoped GitHub App credential for Actions dispatch and variable
read only; do not place production database or storage credentials in the
timer. This alternative is a proposal only and requires approval before any
implementation or activation.

**The worker does not enforce this two-object scope at execution time.**
`scripts/cleanup-service.js` calls `public.cleanup_expired_items()` for every
expired lost item, queues associated and orphaned active lost-item assets,
calls `auth.cleanup_expired_sessions()` for every expired session, and drains
`cleanupExpiredPrivateFiles`. The latter routine in
`scripts/private-file-storage.js` selects all `pending_deletion` and expired
`temporary` assets. `ENABLE_AUDIT_LOG_CLEANUP` remains explicitly `false`, so
the 90-day audit purge is excluded. These global queries can affect records
that become eligible later, beyond the two current objects. The conditional
approval for the two pairs alone would not satisfy its execution-time scope
condition; the user subsequently approved this broader recurring policy on
2026-12-01. No cleanup was run during either read-only preflight.

The production migration record
`20261130_phase09_preserve_resources_on_account_delete.sql` was absent from
the production migration table in the earlier read-only check, consistent
with the archived snapshot gap recorded in Package B. Work package C did not
apply it.

### Proposed schedules and safeguards

The schedule change merged as `20cee1332f741555b55c474cf0ff1dc77f8e6001`
preserves manual recovery dispatches, default-branch guards, and the shared
`campusconnect-hosted-maintenance-${{ github.repository }}` concurrency group.
PR #5 merged the recovery-pair protection and hosted inventory as
`c9257723d919d7c65f015a56945827eb7b124016`; main CI passed on that SHA.
`ENABLE_HOSTED_SCHEDULES` must equal the string `true` for scheduled backup,
cleanup, or freshness jobs to run; absent or different values skip scheduled
jobs. After the final pre-activation check at 15:05:55.123 UTC, the
user-approved repository variable was saved as `true` and verified in GitHub
Settings → Actions Variables at **2026-12-01 15:11:22 UTC**. GitHub displayed
the update as "now"; its exact save timestamp was not exposed. The first
schedule-triggered runs have not occurred yet. At activation, manual dispatches
were not gated by that variable and none was dispatched. A `confirm_full_scope`
input was later added on the unmerged `security-audit` worktree only; it is not
present on `main`. Production direct manual cleanup dispatch remains ungated
by that input. External-scheduler cleanup remains gated by the variable and
scheduler mode.

The Actions Variables page confirms that `EXPECTED_S3_ENDPOINT_HOST` is set
to `<verified-production-storage-host>` and
`EXPECTED_S3_BUCKET` is set to `campusconnect-files`. The
`PROTECTED_BACKUP_FILE` variable is set to the verified Package B archive
listed below. The schedule gate is enabled, and the audit-purge opt-in remains
absent/disabled. A Neon branch check alone is not treated as proof of the
storage target. The backup role remains read-only on S3; cleanup uses the
separate object-delete credential. Both use the expected production Neon
branch guard.

The backup, cleanup, and freshness schedules are configured for
02:17, 03:47, and every 15 minutes respectively, in UTC. The freshness
workflow performs a read-only `rclone` inventory of
`${RCLONE_REMOTE}:CampusConnectBackups`, using the `RCLONE_CONFIG` Actions
secret and `RCLONE_REMOTE` repository variable. It considers a backup complete
when a non-empty archive has a matching non-empty `.sha256` sidecar, and
calculates age from the older file modification time. It allows up to **five
minutes** of clock skew: a timestamp in that range is treated as the current
time, while a pair with either timestamp more than five minutes in the future
is excluded from freshness selection. If another eligible complete pair
exists, that pair determines freshness; otherwise the check fails with
`BACKUP_PAIR_FUTURE_DATED`. It alerts if there is no complete pair or the
newest eligible complete pair is older than **26 hours**. An overdue eligible
pair remains `BACKUP_PAIR_OVERDUE`, even when a future-dated pair is also
present; the JSON diagnostic reports complete/eligible pair counts,
future-dated pair count, tolerated future timestamp count, and the five-minute
tolerance. Operators can distinguish a missing/incomplete inventory
(`NO_COMPLETE_BACKUP_PAIR`), future metadata (`BACKUP_PAIR_FUTURE_DATED` or a
nonzero `future_dated_pair_count`), and a genuinely overdue eligible pair
(`BACKUP_PAIR_OVERDUE`) in the failed step's JSON output. A current eligible
pair with an excluded future-dated pair reports
`BACKUP_PAIR_CURRENT_WITH_FUTURE_DATED_PAIR` for investigation without
triggering a freshness failure. This check assesses pair presence and
freshness; it does not verify the archive contents against the checksum. The
backup verification below records that separate checksum check. The freshness
workflow reads Drive but makes no Drive, database, or object-storage writes. A
separate workflow is necessary because a failure-notification step inside
backup cannot detect a workflow that never starts. The maintenance jobs share
a concurrency group with `cancel-in-progress: false` and `queue: max`: jobs do
not overlap, and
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
step, then use **Run workflow** on the default branch. A manual freshness
dispatch reruns only the read-only Drive-pair check; it does not start a backup
or report a backup workflow run ID.

### Read-only Drive inventory and retention preflight — 2026-12-01

The hosted [Drive retention dry-run #4](https://github.com/adityagupta000/resource_share/actions/runs/46665873953)
ran via `workflow_dispatch` on `main` SHA
`c9257723d919d7c65f015a56945827eb7b124016`. It started at 14:18:28 UTC,
completed at 14:19:53 UTC, and took 1m 25s total (the job took 1m 21s).
The default-branch guard passed. The workflow listed files in
`CampusConnectBackups`, then ran the 30-day retention command with
`--dry-run --min-age 30d` and explicit exclusions for the protected archive
and its `.sha256` sidecar. No Drive deletion or write was performed.

The complete file-only inventory contained exactly two entries:

- `backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age`
  — 3,049,805 bytes; modified 2026-12-01 07:20:30.085 UTC.
- `backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age.sha256`
  — 146 bytes; modified 2026-12-01 07:20:30.091 UTC.

**Retention result: 0 deletion candidates.** Both members of the Package B
recovery pair from backup run #6
([run #46597320746](https://github.com/adityagupta000/resource_share/actions/runs/46597320746))
were present exactly once; the archive name matched `PROTECTED_BACKUP_FILE`,
and the workflow also excluded its `.sha256` sidecar. PR #5's exact-name
exclusions and offline rclone fixture test protect this pair after it is older
than 30 days. The hosted run confirms the pair's presence and the current
zero-candidate result; because these files are not yet 30 days old, that result
alone does not exercise the age boundary. Keep the variable on this pair until
a replacement pair has passed recovery verification; then update it to the
new archive name. The earlier dry-run #3 also reported zero candidates but did
not expose an item-by-item listing; run #4 supplies that complete inventory.

The local OAuth client remains unavailable and was not used. This does not
block the hosted inventory, which used the repository's `campusconnect-drive`
remote and the configured protected-file variable.

### Isolated cleanup proof

Cleanup behavior was tested against disposable Compose database
`campusconnect_workpackage_c` and private RustFS bucket
`cc-workpackage-c-bucket`; no production endpoint or credentials were used.
The initial fixtures were an expired temporary asset, unexpired temporary
survivor, active referenced asset, pending-deletion asset, and expired lost
item with an asset. Each fixture object initially matched its inventory size
and SHA-256. Test-only older and younger session/audit fixtures were also
created.

| Check                                      | Result and observed evidence                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First cleanup                              | **PASS.** Run `5af081f0-1c3a-4539-99b5-eef3e48576de` archived one lost item and removed one expired session, one older audit row, and three eligible objects/rows.                                                                                                                                                                                   |
| Survivors and archival                     | **PASS.** The expired lost item is archived exactly once. Active referenced and unexpired temporary assets remain with original bytes. Final state: one archived lost-item row; one valid session and one younger audit row; no eligible expired session/audit row.                                                                                  |
| Repeat cleanup                             | **PASS.** Run `c460d2f2-5244-4d94-8502-22693f4b1576` repeated the operation without duplicate archival or additional deletion.                                                                                                                                                                                                                       |
| Transient storage error                    | **PASS.** Run `343382dd-9cd6-43bb-8a2b-f9c8f20ee882` recovered from an injected S3 503 after one retry; the private-file stage was attempted twice.                                                                                                                                                                                                  |
| Object deleted, DB transaction rolled back | **PASS.** Run `96ee3d9b-31b6-400c-b957-e6d2425ed325` failed safely with SQLSTATE `40001` after object deletion; the row remained. Retry `9712b1cb-ccc1-45a6-9c51-09d8694aec97` removed the stale row while tolerating the already-absent object. Final idempotency run `5bbcbb18-4767-425a-8232-bc02e1e875cd3` completed with zero deletions.        |
| End-state verification                     | **PASS.** Bucket contains only the two expected survivors. Their rows/statuses remain `active` and `temporary`, and downloaded bytes still match original hashes. The expired temporary, expired lost-item asset, pending-delete, transient-failure, and rollback fixtures have neither rows nor objects. Exactly one lost-item archive row remains. |

The cleanup worker reports a generated run ID, safe stage/code, per-stage
counts, attempt/retry information, and elapsed time. The fault tests exercised
both transient object-store failure and the non-atomic boundary where object
deletion succeeds but the database transaction rolls back.

### Validation, rollout, and current result

| Check                                                    | Status                           | Result                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read-only production schedule/pg_cron/Compose inventory  | PASS                             | No `pg_cron` jobs or production-targeting Compose cron worker. Maintenance workflows remain active, `main` retains the configured cron triggers, and `ENABLE_HOSTED_SCHEDULES=true`; no scheduled events were listed by 10:47 IST.                                                                       |
| Production cleanup eligibility                           | PASS (read-only, 10:15 IST)      | Current check on the verified production DB/storage targets found 2 pending-deletion rows; both objects exist and match row sizes. Neither has a parent FK or live resource/lost-item URL reference. Row-by-row identity versus Dec 1 cannot be established because identifiers were not retained.       |
| Cleanup policy scope                                     | APPROVED (global policy)         | The worker has no two-object allowlist and processes all eligible lost items, file assets, and sessions. The dated operational authorization covered this recurring scope after review. The 90-day audit purge remains disabled.                                                                                                   |
| Schedule activation                                      | PASS                             | After the user-approved fresh preflight, `ENABLE_HOSTED_SCHEDULES=true` was saved via GitHub Settings and verified at 2026-12-01 15:11:22 UTC. GitHub displayed the update as "now"; the exact save timestamp was not exposed. Audit-purge remains absent/disabled; no workflow was manually dispatched. |
| Hosted Drive retention dry-run                           | PASS                             | Run [#46665873953](https://github.com/adityagupta000/resource_share/actions/runs/46665873953) on main SHA `c9257723d919d7c65f015a56945827eb7b124016` completed successfully; 0 candidates and no deletion.                                                                                               |
| Drive item-by-item inventory                             | PASS (read-only, 10:15 IST)      | `campusconnect-production.conf` with `campusconnect-drive` listed the protected archive (3,049,805 bytes) and sidecar (146 bytes). Both are currently present; no Drive write/prune occurred.                                                                                                            |
| Retention protection for the last verified pair          | PASS (rule and current presence) | PR #5's exclusions and offline rclone fixture test cover the 30-day case. The protected archive/sidecar remain present in the current read-only listing.                                                                                                                                                 |
| Isolated cleanup, retries, rollback, and survivors       | PASS                             | Fixture behavior and end state are recorded above; two expected survivor objects remain with matching hashes.                                                                                                                                                                                            |
| Focused Jest tests                                       | PASS                             | 2 suites / 9 tests for cleanup and backup freshness.                                                                                                                                                                                                                                                     |
| Changed JavaScript/TypeScript lint                       | PASS                             | ESLint completed on the changed workers and tests.                                                                                                                                                                                                                                                       |
| TypeScript typecheck                                     | PASS                             | `npm run typecheck` completed successfully.                                                                                                                                                                                                                                                              |
| Workflow YAML parsing                                    | PASS                             | All three workflow files parsed; each contained the expected job definition.                                                                                                                                                                                                                             |
| Production backup/cleanup dispatch and Drive write/prune | NOT RUN                          | No production workflow was manually dispatched and no Drive write/prune was performed. No repository `schedule` runs appeared through the 12:09 IST post-removal query.                                                                                                                                  |
| Simulated freshness alert and inbox delivery             | PASS                             | Run [#46652911711](https://github.com/adityagupta000/resource_share/actions/runs/46652911711) completed the forced overdue path; the safe alert step succeeded and the user confirmed receipt in the GitHub web inbox. No database, storage, or Drive writes occurred.                                   |
| PR merge and main CI                                     | PASS                             | PR #5 merged as `c9257723d919d7c65f015a56945827eb7b124016`; main CI run [#46660405490](https://github.com/adityagupta000/resource_share/actions/runs/46660405490) passed on that SHA.                                                                                                                    |
| Freshness monitor scheduled event                        | MISSING as of 12:09 IST          | The active `*/15 * * * *` workflow had no visible `schedule` run in the post-removal repository-wide query; next expected tick is 12:15 IST. The forced-overdue simulation was manual and does not prove cron delivery.                                                                                  |
| Schedule-triggered production runs                       | MISSING as of 12:09 IST          | The latest `main` query returned zero `schedule` runs after probe removal. The probe was active on SHA `95b2095f4924cb74c73c7a93045bb24906c9e1b0`; next daily backup/cleanup windows are Dec 3 at 07:47/09:17 IST.                                                                                       |

The schedule branch was prepared from `main` at
`de526a1716e2d25047c30aaa4e56a9b3edbc7001`; PR #4 merged at
`20cee1332f741555b55c474cf0ff1dc77f8e6001`. PR #5 then merged the protected
recovery-pair inventory and guard at `c9257723d919d7c65f015a56945827eb7b124016`.
Main CI passed on that SHA. This follow-up did not change the default branch.
No full repository test suite was run.

### Activation record and rollback runbook

The dated operational authorization covered schedule activation after the final read-only preflight at
2026-12-01 15:05:55.123 UTC. `ENABLE_HOSTED_SCHEDULES=true` was saved via
GitHub Settings and verified at **2026-12-01 15:11:22 UTC**. GitHub displayed
the update as "now"; the exact save timestamp was not exposed.
The cleanup workflow's audit-purge setting remains disabled. The schedule gate
is true and both cron triggers remain configured, but the expected first
backup and cleanup events were still absent in the 2026-12-02 12:09 IST
repository-wide schedule query. Do not
report a scheduled execution until a successful `schedule` event is observed
on `main`.

Maintain these safeguards while schedules are enabled:

1. Keep `PROTECTED_BACKUP_FILE` set to
   `backup_2026-12-01T07-20-01-102Z_48d40b95-52e3-4e95-89c0-4bf696b3d8cb.tar.gz.age`.
   The workflow excludes its `.sha256` sidecar. The hosted inventory and
   read-only local listing confirmed both files present (latest check:
   December 2, 10:15 IST). Update the variable only after a replacement pair
   passes recovery verification.
2. Keep `EXPECTED_S3_ENDPOINT_HOST` and `EXPECTED_S3_BUCKET` set to the
   independently verified production storage target. Keep backup and cleanup
   credentials distinct and confirm the Neon branch guard still names
   `<verified-production-branch>`.
3. Keep `ENABLE_AUDIT_LOG_CLEANUP=false`; the 90-day audit purge has no
   approval. The recurring cleanup policy and schedule activation were approved
   on 2026-12-01.
4. If schedules are rolled back and later re-enabled, immediately repeat the
   read-only cleanup counts, live-reference checks, and object-existence checks.
   If scope or target differs, do not reactivate; report the change for review.
5. Observe successful `schedule` event runs on `main`; manual runs are not
   schedule proof. The first expected backup (2026-12-02 02:17 UTC) and cleanup
   (03:47 UTC) remained absent in the 12:09 IST query on December 2.

Rollback to manual-only: set `ENABLE_HOSTED_SCHEDULES` to anything other than
`true` (or remove it), verify future scheduled and external-scheduler runs are
skipped, and leave `workflow_dispatch` intact. The current production
`workflow_dispatch` has no per-run full-scope confirmation and targets all
currently eligible records rather than a named-pair test. Do not use it for
this verification. Inspect Actions for running or queued production jobs and
deliberately cancel/stop them; changing the variable does not stop a job
already in progress. A reviewed revert may remove schedule triggers but must
preserve manual dispatch and freshness failure visibility.

The operator route is recorded as the user's GitHub web inbox, and delivery of
the simulated overdue alert passed. The probe-removal commit on `main` is
`42a286206580c57b28f74743fd91ec8bf346901b`. CI status for that exact SHA was
not rechecked in this follow-up.
`ENABLE_HOSTED_SCHEDULES=true` is verified; the audit-purge opt-in remains
absent/disabled. `EXPECTED_S3_ENDPOINT_HOST`, `EXPECTED_S3_BUCKET`, and
`PROTECTED_BACKUP_FILE` are set to the verified production targets and archive.
The protected pair remains present in the December 2 read-only listings. No
production backup or cleanup was manually dispatched. A one-time Cloudflare
Cron-triggered backup was later verified; scheduled cleanup remains unverified.
The temporary probe is no longer present on `main`.

**Work package C result: IMPLEMENTED; PRODUCTION ROLLOUT NOT COMPLETE.** The
change is merged, CI passed, isolated cleanup and focused tests passed, the
simulated freshness alert was received, and the hosted Drive inventory passed
with the verified recovery pair protected. The dated operational authorization covered the broader
recurring cleanup policy; the fresh pre-activation check at 14:44:20.473 UTC
found the same two pending-deletion objects, both present and unreferenced.
The final pre-activation check at 15:05:55.123 UTC found no scope change.
`ENABLE_HOSTED_SCHEDULES=true` was saved during rollout and rechecked as true
on December 2; audit purge remains disabled. The backup-only Cloudflare Cron
test below succeeded and its archive pair was verified. Package C remains
incomplete until scheduled cleanup succeeds and its production effects are
independently verified.

### Package C pre-cutover read-only recheck — 2026-12-02 12:27 UTC

This historical preflight was completed on `main` SHA
`b81a442d367cc6c82e0d51d4af205cd47859ca11`; main CI
[#46839489478](https://github.com/adityagupta000/resource_share/actions/runs/46839489478)
passed. The `event=schedule` query found no Hosted backup or Hosted cleanup
runs. Freshness run
[#46872366097](https://github.com/adityagupta000/resource_share/actions/runs/46872366097)
failed at 11:33:30 UTC after the then-current workflow-run proxy reported a
28.21-hour age against the 26-hour threshold. This predates the Drive-pair
implementation merged in PR #10 and is not a result from that implementation.

The read-only database query completed at 12:26:27 UTC against `neondb`,
branch `<verified-production-branch>`, in a `READ ONLY` transaction as
`neondb_owner`. The private-object target matched the documented production
host and `campusconnect-files` bucket. Read-only `HeadObject` checks found
both pending-deletion objects and all four live referenced objects.

| Cleanup category                             | Eligible at preflight | Resulting scope                                                                                                                             |
| -------------------------------------------- | --------------------: | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Expired lost items                           |                     0 | No rows to archive.                                                                                                                         |
| Active assets attached to expired lost items |                     0 | No objects to queue.                                                                                                                        |
| Orphaned active lost-item assets             |                     0 | No objects to queue.                                                                                                                        |
| Expired temporary files                      |                     0 | No objects to delete.                                                                                                                       |
| Pending-deletion private-file rows           |                     2 | Both objects existed; neither row had a live resource, lost-item, or profile reference. These were the only row/object deletion candidates. |
| Expired sessions                             |       0 (5 unexpired) | No rows to delete.                                                                                                                          |
| Audit rows older than 90 days                | 0 (26 within 90 days) | Purge remained disabled by `ENABLE_AUDIT_LOG_CLEANUP=false`.                                                                                |

Two active resource references, one active profile reference, and one active
unexpired lost-item reference were confirmed; all four corresponding objects
returned successful `HeadObject` results. No cleanup function, workflow,
database mutation, object deletion, or Drive write was performed.

At this preflight, the read-only Drive inventory contained the protected
Package B archive and sidecar only. The 30-day retention dry-run found zero
candidates; no file was pruned. The later backup-only run and its new pair are
recorded below.

The read-only scheduler probe
[#46872362640](https://github.com/adityagupta000/resource_share/actions/runs/46872362640)
completed on `main` at 11:33:22 UTC as `workflow_dispatch`. Its request ID
`cc-probe-20261202T113319Z` matched the Worker `dispatch_confirmed` log and
the GitHub run ID. This verified probe correlation only, not a production
maintenance run.

### Drive-pair freshness implementation — 2026-12-02

PR #10 merged the read-only Drive-pair check. Its CI run
[#46913390140](https://github.com/adityagupta000/resource_share/actions/runs/46913390140)
passed. Five focused tests cover the 26-hour boundary, a missing sidecar,
selection by the older pair timestamp, invalid metadata, and mismatched
sidecar names. A read-only replay of the pre-backup Drive inventory found one
complete pair at 29.28 hours and correctly reported it overdue; that replay
predated the successful backup documented below. The scheduled run
[#46872366097](https://github.com/adityagupta000/resource_share/actions/runs/46872366097)
was still using the old proxy on SHA `b81a442`; it does not validate the
merged Drive-pair implementation.

### One-time automatic backup test — 2026-12-02

The dated operational authorization covered one backup-only test at 20:00 IST. Cloudflare Cron invoked
the existing `hosted-backup.yml` workflow on `main`; this was not an operator
or manual API dispatch. GitHub records the workflow event as
`workflow_dispatch`, matched to the Worker timer by its request ID and run ID.

- Worker timer: cron `30 14 2 12 *`; temporary version
  `a098ad3a-1c6d-492a-8dcf-e096a60beb4b`; mode `external`.
- Worker log: `event=dispatch_confirmed`,
  `request_id=cc-backup-test-20261202T1430Z`,
  `run_id=46903356910`, `scheduled_at=2026-12-02T14:30:17.000Z`.
- GitHub run:
  [#46903356910](https://github.com/adityagupta000/resource_share/actions/runs/46903356910);
  event `workflow_dispatch`; actor `campusconnect-scheduler[bot]`; SHA
  `e03cba8677590d39d683c5796108934c34f47b86`; started
  `2026-12-02T14:30:21Z`; duration **1m 52s**; conclusion **success**.
  The default-branch and production storage-target checks passed.
- Read-only target check: database `neondb`, Neon branch
  `<verified-production-branch>`; private storage endpoint
  `<verified-production-storage-host>`,
  bucket `campusconnect-files`.
- New Drive archive:
  `backup_2026-12-02T14-31-37-972Z_42c4bee3-6246-4607-843c-a09c84240172.tar.gz.age`
  (**3,050,575 bytes**); sidecar
  `backup_2026-12-02T14-31-37-972Z_42c4bee3-6246-4607-843c-a09c84240172.tar.gz.age.sha256`
  (**146 bytes**). Downloaded archive SHA-256 and sidecar both equal
  `75e635c2e4663c2dba8376642c66f16a7a9362d36c8579da3b6e53694bf63642`.
- Protected Package B archive and sidecar from run #46597320746 both remained
  present. Drive inventory contained only the old pair and new pair after the
  run. The 30-day retention dry-run had **0 candidates** before and after;
  no existing file was pruned.
- Rollback: Worker was restored to version
  `4c8db920-3f3c-4cbc-95c2-86e410e3f3b9`, mode `probe`, cron
  `3,13,23,33,43,53 * * * *`. `HOSTED_SCHEDULER_MODE` was unset again;
  `ENABLE_HOSTED_SCHEDULES=true` was preserved. The audit purge remains
  disabled. Native GitHub cron definitions remain backup `17 2 * * *`,
  cleanup `47 3 * * *`, and freshness `*/15 * * * *`.

No cleanup ran during this test. Scheduled cleanup verification remains open;
Package C is **not complete**.
