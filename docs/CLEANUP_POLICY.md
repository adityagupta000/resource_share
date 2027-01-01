# Cleanup policy and cutover decisions

- [Cleanup policy and authorization matrix — 2026-12-03](#cleanup-policy-and-authorization-matrix--2026-12-03) · [Package C automatic cleanup verification — preparation checkpoint](#package-c-automatic-cleanup-verification--preparation-checkpoint) · [Scheduler inventory and proposed production cutover — 2026-12-03 16:29 IST](#scheduler-inventory-and-proposed-production-cutover--2026-12-03-1629-ist)

[Hosted cleanup and disaster recovery](DISASTER_RECOVERY.md)

**Historical checkpoint:** the entries below record decisions and observations
from December 1–3, 2026. References to `current main`, unmerged branches, hosted
variables, and pending actions describe that checkpoint, not the current
repository or live service. The review base `381ee0ea20391b1f442e1a8e08072c0b5437a604`
has different cleanup gates; current hosted variables and runs were not queried.
See the current source configuration in
[disaster recovery](DISASTER_RECOVERY.md#current-repository-workflow-configuration).

## Current worker contract and historical limits

At documentation base `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`,
`scripts/cleanup-service.js#runCleanupOnce` performs branch/storage/configuration
checks, then separately runs item archival, expired-session cleanup, optional
audit retention and private-file batches. Default batch size is 100 (accepted
1–1,000), attempts three (accepted 1–10), initial retry delay 300 ms; these are
configured constants, not measured completion-time guarantees. Retries apply
only to classified transient failures. Safe stage/code/count/run-ID records
report partial progress and exhausted failures; stages are not one global
database/storage transaction. Audit cleanup defaults off and hosted YAML sets
it false independently of other stages.

The local cron target calls this worker daily at 02:00 UTC. Hosted cleanup
uses the direct endpoint/restricted cron role, independent target guards and
the documented enablement/full-scope gates. Optional `--named-assets` is a
distinct exact-two-UUID investigation mode that skips global stages and
revalidates pending-deletion eligibility/locks/references; the scheduled
workflow does not accept named IDs. A historical count of two cannot authorize
two arbitrary current rows. Queueing/pausing a scheduler does not cancel jobs
already accepted by GitHub. [Storage](PRIVATE_OBJECT_STORAGE.md) explains
the database/physical-object failure window, retries and read-only orphan review.

The dated approval/status discussions below are historical operational change
records, not present permission to run production cleanup. Historical fixture
counts and durations lack a distributed original raw harness in the clone;
they remain reported outcomes for their stated revision/target only. Reproduce
current behavior with tracked cleanup tests and the disposable PostgreSQL
procedure in [Testing](TESTING_FRAMEWORK.md). Do not infer current target
identities, eligible counts, scheduler values or production effects from them.

## Cleanup policy and authorization matrix — 2026-12-03

### Approval chronology and trigger boundaries

- On 2026-12-01, after read-only preflight, the dated operational authorization covered the **global
  recurring cleanup policy** recorded in Package C. This approves processing
  every record that meets the documented eligibility rules at execution time;
  it is not authorization limited to the two rows counted during preflight.
- On 2026-12-02, the separate one-time production test was for the hosted
  **backup workflow only**. It did not run or authorize a one-time cleanup.
  The backup test found zero Drive-retention candidates, so it pruned nothing.
- The latest recorded hosted evidence found no scheduled cleanup run through
  2026-12-02 12:09 IST. A successful isolated cleanup proof is not evidence
  that production cleanup ran. No production cleanup was run for this review,
  and this review does not authorize one.
- Scheduled cleanup remains controlled by `ENABLE_HOSTED_SCHEDULES` and the
  scheduler mode. The current `main` `workflow_dispatch` has no explicit
  `confirm_full_scope` input and is not protected by the unmerged change on
  `security-audit`; it can target **all currently eligible production records
  and files**. Do not manually dispatch it for this verification.
  External-scheduler dispatches continue to require the external scheduler
  mode and schedule gate. A named-pair test is not supported or authorized by
  this workflow.

### Eligible categories, retention, and approval

| Category                                                      | Eligibility and effect                                                                                                                                          | Recurring policy                                                                                            | One-time production cleanup                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Lost-item records                                             | Archive when `expires_at < NOW()` (7 days after creation, or 24 hours after claim); queue linked active lost-item assets for deletion.                          | Approved globally on 2026-12-01.                                                                            | Not authorized; historical test authorization covered only two named file assets, and their IDs are unavailable.                                            |
| Temporary private files                                       | Delete the object and asset row when status is `temporary` and `expires_at <= NOW()`; a current lost-item image reference also excludes the asset.              | Approved globally on 2026-12-01.                                                                            | Not authorized; out of the named-asset scope.                                                                                                |
| Pending-deletion private files                                | Delete the object and asset row once status is `pending_deletion`; there is no additional grace period. A current lost-item image reference excludes the asset. | Approved globally on 2026-12-01.                                                                            | Pending: only the two previously identified row identities may be tested; IDs are unavailable and only read-only verification is authorized. |
| Expired sessions                                              | Delete sessions when `expires_at < NOW()`; the existing expiry assigned at session creation remains the retention boundary.                                     | Approved globally on 2026-12-01.                                                                            | Not authorized; out of the named-asset scope.                                                                                                |
| Security audit events                                         | When explicitly invoked, the database helper deletes events older than 90 days; `ENABLE_AUDIT_LOG_CLEANUP` is explicitly false in the hosted workflow.          | **Not approved; disabled independently** of the other cleanup stages.                                       | Not authorized; purge remains disabled.                                                                                                      |
| Drive backup archive/sidecar pairs (separate backup workflow) | Retain for 30 days; prune only aged pairs and preserve the configured protected archive and its sidecar.                                                        | Recurring backup/retention workflow was approved separately; the December 2 test had zero prune candidates. | The one-time approval covered backup creation/verification only, not a cleanup test.                                                         |

The daily worker continues to select all currently eligible records under the
approved global recurring policy. The one-time test is separately scoped to
two named pending-deletion asset rows, not two arbitrary rows matching the
same count. Their identities were omitted from the historical preflight and
are unavailable. An optional execution-time named-asset path is being added
for isolated verification; production execution remains blocked until the
exact IDs and fresh eligibility/reference checks are available and the owner
approves the exact window. Do not use `confirm_full_scope` for this test.
Audit purge remains disabled in all cases.

The private-file query locks candidate asset rows and excludes currently
referenced lost-item images. Supported attachment paths also lock and validate
the asset row, so an attachment that wins the lock is visible to cleanup's
eligibility query, while cleanup that wins the lock makes a queued asset
unattachable. Existing disposable-target integration coverage exercises a
shared image reference, and cleanup tests cover transient failure and retry,
including object deletion succeeding before a database rollback. Those tests
do not establish production execution or authorize a production test.

## Package C automatic cleanup verification — preparation checkpoint

### Scheduler, current run evidence, and scope gate — 2026-12-03 15:22 IST

- The approved recurring scheduler in the rollout record is GitHub Actions'
  native `schedule` event for `.github/workflows/hosted-cleanup.yml` at
  `47 3 * * *` UTC. The Cloudflare Worker was a temporary backup-only test
  scheduler and was restored to probe mode; it is not approved as the cleanup
  scheduler.
- Current `main` was `2585dfa235f848dbab3fde7cd8043d8b3dd2b6d8`. The latest
  cleanup run returned by GitHub was
  [#47025599162](https://github.com/adityagupta000/resource_share/actions/runs/47025599162):
  event `schedule`, created `2026-12-03T03:10:35Z`, conclusion `skipped`.
  Its cleanup job was skipped, so it did not build or invoke the worker. The
  observed time is earlier than the configured `03:47Z` cron; the available
  run record does not explain the discrepancy or which schedule-gate variable
  caused the skip. This is not automatic cleanup verification.
- At this SHA, `main` still permits `workflow_dispatch` without a per-run
  full-scope confirmation. The `confirm_full_scope` input added in the
  `security-audit` worktree is unmerged and does not protect production.
  Manual dispatch therefore remains unsuitable for this verification.
- The previous successful cleanup run,
  [#46221770815](https://github.com/adityagupta000/resource_share/actions/runs/46221770815),
  was `workflow_dispatch` on 2026-11-29. Its logs report one private file
  removed, but the worker's Neon branch differed from the approved production
  branch. It is not production evidence and is not an automatic-scheduling
  proof.
- At this checkpoint, GitHub reported no queued, in-progress, or waiting
  cleanup, backup, or freshness run. The December 3 scheduled backup also
  skipped; no maintenance run was active during these checks.
- The latest recorded production eligibility preflight remains the
  2026-12-02 12:26:27Z read-only query, which found two pending-deletion
  candidates and zero in the other cleanup categories. Its exact row IDs and
  storage keys were intentionally omitted, so it cannot identify today's
  intended objects or support an exact-identity authorization.
- The local `.env` configuration available for this review targets a
  nonproduction branch and the `<disposable-test-bucket>` bucket. The
  configured database client has no connection, and no production
  backup/read-only storage credentials are available locally. No production
  database or object-store query was attempted using the test target, and no
  current production counts, object identities, live-reference checks, or
  survivor `HeadObject` evidence were obtained.

### Operational scope and execution status — 2026-12-03 16:19 IST

- The authorized scope specified **two specific named pending-deletion rows** for the
  proposed test and explicitly authorized read-only verification only. The
  exact IDs and storage keys are unavailable; matching the historical count
  of two cannot establish identity.
- The sanitized output recorded in the operational handoff describes the historical
  2026-12-02 preflight: `neondb` on branch `<verified-production-branch>`, queried
  using `neondb_owner`; two pending-deletion rows, zero in other cleanup
  categories, both candidate objects existed, had no live references, and
  four active referenced objects existed. These are stale facts, not current
  execution evidence. No candidate IDs were retained. No cleanup was run.
- Scheduler status recorded in the operational handoff: workflows active on Dec 3, configured
  native cleanup schedule `03:47 UTC`, `ENABLE_HOSTED_SCHEDULES=true`,
  external scheduler mode unset, Cloudflare probe mode, and no active GitHub
  maintenance run reported at 15:58 IST. These gate values and run status were
  not independently rechecked at 16:19 IST. The scheduled cleanup event
  #47025599162 was skipped and is not cleanup evidence.
- The exact historical candidate identities, a fresh preflight, current object
  HEAD results and survivor evidence, named-pair run approval, and a production
  execution window are still missing. No production dispatch, schedule change,
  DB write, or object deletion is authorized or performed.
- The `security-audit` worktree now has an optional execution-time
  `--named-assets <uuid-1>,<uuid-2>` path for isolated verification. It
  requires exactly two distinct UUIDs; selects and deletes only those IDs in
  pending-deletion state; rechecks live lost-item references in both the
  locked candidate query and delete statement; fails without deleting either
  object if either named target is missing, ineligible, locked, or referenced;
  and skips global archive/session/audit stages. The default recurring worker
  path and hosted schedule remain unchanged. Unit tests pass; the disposable
  PostgreSQL integration tests were authored but skipped because the
  disposable DB/storage target is not configured and Docker is unavailable.
  Do not invoke this path against production without the missing identities,
  fresh preflight, and explicit exact-scope/window approval. The existing
  scheduled workflow does not accept named IDs, so any future automatic
  one-time test must use an approved scheduler path that passes the explicit
  IDs while preserving this guard; do not repurpose the global daily schedule.
- Verification on `security-audit`: cleanup unit tests passed 8/8, TypeScript
  typecheck and cleanup-file ESLint passed, and `git diff --check` passed.
  The disposable PostgreSQL integration file reported 19 skipped tests because
  `PRIVATE_UPLOADS_DATABASE_TEST` and `UPLOAD_STORAGE_DIR` are unset and the
  Docker engine is unavailable. The project standalone validation built the
  production app and served the home page, but its complete Jest and auth-runtime
  assertions failed in `revoked-session-route-matrix.test.ts` (12 failures in
  the full suite, 9 in auth-runtime); those assertions do not cover cleanup.

**Stopped before production activation.** The only approval currently supplied
for this one-time test is read-only verification. Once the owner performs a
fresh production read-only preflight and provides exact identities, share the
candidate scope and proposed UTC window for explicit approval. Repeat the
checks immediately before that window and rely on the approved scheduler's
automatic invocation; never substitute a manual run.

## Scheduler inventory and proposed production cutover — 2026-12-03 16:29 IST

### Current implementation and observed state

- The three active native GitHub Actions workflows are `Hosted encrypted
backup`, `Hosted cleanup`, and `Hosted backup freshness`. On production
  `main`, backup currently has a native `17 2 * * *` cron (07:47 IST), cleanup
  `47 3 * * *` (09:17 IST), and freshness `*/15 * * * *`. The prepared branch
  removes the backup cron so it is manual-only. Native scheduled jobs require
  `ENABLE_HOSTED_SCHEDULES=true` and `HOSTED_SCHEDULER_MODE` not equal to
  `external`. The current repository does not expose a separately verifiable
  GitHub Actions-variable read through the available read-only tooling.
- Fresh GitHub Actions inspection at 16:29 IST found all three workflows
  active and no queued or in-progress production runs. The latest Dec 3 native
  backup schedule run [#47003257037](https://github.com/adityagupta000/resource_share/actions/runs/47003257037)
  and cleanup run [#47025599162](https://github.com/adityagupta000/resource_share/actions/runs/47025599162)
  both had their only job skipped. Their recorded event times
  (`00:26:15Z` and `03:10:35Z`) precede the configured cron times, and the
  skipped jobs provide no step logs or gate values to explain why. This is
  not successful scheduling or workload evidence. The latest freshness run
  returned was Dec 2 and failed on the then-current 26-hour backup-age check;
  that run used an earlier SHA and predates the current Drive-pair evidence.
- The last owner-reported variable state was
  `ENABLE_HOSTED_SCHEDULES=true`, `HOSTED_SCHEDULER_MODE` unset, with
  Cloudflare in probe mode. It was reported at 15:58 IST, not independently
  re-read, and does not establish values at the skipped event times.
- Cloudflare's tracked safe config remains `SCHEDULER_MODE=probe` with the
  offset probe cron `3,13,23,33,43,53 * * * *`. In external mode, the Worker
  currently maps backup, cleanup, and freshness according to its prior
  implementation; the prepared branch removes backup from the map and retains
  `47 3 * * *` cleanup plus `*/15 * * * *` freshness. For non-probe work it
  checks the global schedule gate and
  `HOSTED_SCHEDULER_MODE=external`, dispatches the existing workflow on
  `main`, and correlates the timer with a matching `workflow_dispatch` run by
  request ID and run ID. It uses a repository-scoped GitHub App with Actions
  read/write and Variables read permissions; the private key stays in
  Cloudflare secrets. The new Worker cleanup gate must be merged/deployed
  before relying on `ENABLE_HOSTED_CLEANUP=false` to suppress cleanup dispatch.
- The accepted one-time Cloudflare backup at
  [#46903356910](https://github.com/adityagupta000/resource_share/actions/runs/46903356910)
  succeeded with a correlated timer and `workflow_dispatch`, passed target
  checks, retained the protected backup pair, and pruned zero Drive files.
  Rollback evidence records Worker version `4c8db920-3f3c-4cbc-95c2-86e410e3f3b9`,
  probe mode and probe-only cron restored, `HOSTED_SCHEDULER_MODE` unset,
  `ENABLE_HOSTED_SCHEDULES=true`, and audit purge disabled. This proves one
  backup dispatch and rollback, not recurring external scheduling or cleanup.
- Backup and cleanup share
  `campusconnect-hosted-maintenance-${{ github.repository }}` with
  `cancel-in-progress: false` and `queue: max`; they serialize and queued jobs
  can execute later. Freshness uses a separate group with
  `cancel-in-progress: true`, so a new check can replace an older running
  check. Neither a gate change nor pausing Cloudflare cancels a GitHub run
  already accepted or queued.
- The ordinary operator backup `workflow_dispatch` remains available. The
  proposed cleanup workflow now also requires
  `ENABLE_HOSTED_CLEANUP=true`; direct cleanup additionally requires
  `confirm_full_scope=true`, while external cleanup requires the external
  cutover and both cleanup gates. The cleanup gate is fail-closed when absent.
  `ENABLE_AUDIT_LOG_CLEANUP` remains explicitly false. These changes are
  unmerged on `security-audit`; production `main` does not yet have the
  independent cleanup gate or the full-scope manual confirmation.

### Prepared scheduler configuration: Cloudflare cleanup/freshness, manual backup

The dated operational authorization covered preparing Cloudflare as the recurring scheduler for
freshness and daily cleanup, while explicitly keeping production cleanup
paused. Backup is manual-only on GitHub and has no Cloudflare mapping. This
configuration is not deployed; the tracked Worker default remains probe mode.
It reuses the proven Cloudflare-to-GitHub correlation and rollback evidence.

| Setting                            | Proposed value / effect                                                                                                                                                                                                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloudflare Worker `SCHEDULER_MODE` | `external` only after the workflow and Worker gates are merged and a staged Worker proves it cannot dispatch before cutover                                                                                                                                                           |
| Cloudflare crons (UTC)             | `47 3 * * *` cleanup (09:17 IST); `*/15 * * * *` freshness. No backup cron.                                                                                                                                                                                                           |
| GitHub backup workflow             | `workflow_dispatch` only; no native `schedule` and no Cloudflare dispatch mapping.                                                                                                                                                                                                    |
| `ENABLE_HOSTED_SCHEDULES`          | Keep `true` for the Cloudflare cleanup/freshness path; it does not enable backup automation and does not by itself enable cleanup.                                                                                                                                                    |
| `HOSTED_SCHEDULER_MODE`            | Set to `external` only at cutover. It disables native cleanup/freshness schedule jobs and permits Worker-originated dispatches; never leave both schedulers able to execute.                                                                                                          |
| `ENABLE_HOSTED_CLEANUP`            | `false` or unset until the deletion scope is documented, the cleanup gate is merged, and the owner separately approves activation. It gates both Worker dispatch and the cleanup workflow.                                                                                            |
| `ENABLE_AUDIT_LOG_CLEANUP`         | Keep `false`; audit retention remains independently disabled                                                                                                                                                                                                                          |
| Credentials and targets            | No credential changes: backup DB/object read credentials and Drive encryption/retention stay separate from cleanup DB/object delete credentials. Preserve expected Neon branch, S3 endpoint/bucket guards, protected backup archive/sidecar, and GitHub operator recovery dispatches. |

### Cutover, proof, and rollback gates

1. The owner has accepted Cloudflare recurring scheduling for cleanup and
   freshness and approved backup as manual-only. This is not authorization to
   enable or run cleanup. Confirm repository variables,
   active workflows, and current scheduled-run gates directly in GitHub; the
   15:58 IST report is not enough to explain the Dec 3 skips.
2. Merge/review the manual-only backup workflow, cleanup-specific gate, and
   full-scope manual cleanup confirmation before production settings can rely
   on them. The owner will temporarily disable only Hosted cleanup in GitHub
   Actions and leave the shared schedule gate unchanged while this
   configuration is prepared.
3. Keep cleanup false while staging the Worker in probe mode. Configure the
   cleanup and freshness triggers only, then deploy `SCHEDULER_MODE=external` while
   `HOSTED_SCHEDULER_MODE` is not `external`; Worker dispatch must remain
   inactive and native schedules remain the only eligible scheduler. Confirm
   all running and queued maintenance work has drained before switching modes.
4. At a quiet point outside the cleanup/freshness windows, check queues again and set
   `HOSTED_SCHEDULER_MODE=external`. This makes native scheduled jobs skip;
   the Worker then dispatches freshness while the shared schedule gate is
   enabled; cleanup remains gated off. Backup stays manual-only. The `queue: max` group means a
   queued run must be observed to completion or safely skipped before the
   cutover is declared clean.
5. Accept external proof only if each enabled timer has a Worker
   `dispatch_confirmed` record correlated to a matching GitHub
   `workflow_dispatch` run on `main`, with request ID, run ID, scheduled time,
   SHA, duration, and success. Verify recurring freshness result/alert
   behavior. Backup is not recurring: use the existing accepted backup proof
   and manually initiated GitHub runs for backup verification. Cleanup effects
   are not an acceptance condition while its gate is false. Once policy and
   exact scope are documented, the gate is merged, and the owner separately
   approves activation, repeat fresh preflight and verify its row/object
   effects and survivors.
6. Roll back by pausing the Worker or restoring the documented probe version
   and probe-only cron, confirming no unaccounted dispatch is queued/running,
   then setting `HOSTED_SCHEDULER_MODE` to a non-external value. This turns
   Worker dispatch off and re-enables native cleanup/freshness schedules.
   Backup remains manual-only. Keep `ENABLE_HOSTED_CLEANUP=false`; leave
   `ENABLE_HOSTED_SCHEDULES=true` unless the owner separately orders
   manual-only operation. No already-accepted GitHub job is canceled by
   rollback; monitor the shared group until it drains.

**Preparation only.** The dated operational authorization covered this scheduling design, not production
deployment or cleanup activation. No Worker deployment, GitHub variable
change, production dispatch, cleanup activation, or schedule cutover was
performed. Actual recurring freshness verification remains pending cutover;
cleanup execution remains blocked by its false gate and separate approval.
