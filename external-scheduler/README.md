# CampusConnect external workflow scheduler

This Cloudflare Worker is a reviewable alternative to GitHub's native cron
triggers for cleanup and backup freshness. It dispatches the existing
workflows on `main`; it does not implement cleanup or freshness checks itself.
Backup is deliberately manual-only: it has no native cron and no Worker cron
mapping. Operators launch it from GitHub Actions → Hosted encrypted backup.

## Safe defaults

- `wrangler.toml` starts in `SCHEDULER_MODE=probe` with only the offset probe
  cron enabled.
- The probe dispatches only `hosted-scheduler-probe.yml`. That workflow has no
  secrets, production connection, checkout, or write permission, and prints
  only the event, UTC timestamp, and commit SHA.
- Production dispatches require both GitHub repository variables:
  `ENABLE_HOSTED_SCHEDULES=true` and `HOSTED_SCHEDULER_MODE=external`.
- Cleanup has an independent fail-closed repository variable,
  `ENABLE_HOSTED_CLEANUP`. Keep it unset or `false` until cleanup policy and
  scope are explicitly resolved. Both the Worker and cleanup workflow require
  it to equal `true`; it does not enable audit-log purge.
- External Worker cron mappings are only:
  - Cleanup: `47 3 * * *` UTC (09:17 IST), held off by
    `ENABLE_HOSTED_CLEANUP` until separately approved.
  - Freshness: `*/15 * * * *` UTC, read-only and alerts when no complete valid
    backup pair meets the 26-hour age limit.
- The backup workflow retains its operator `workflow_dispatch`, but its native
  `schedule` trigger and Cloudflare dispatch mapping are removed.
- Cleanup and freshness workflows enforce the schedule/cutover gates for
  Worker-originated `workflow_dispatch` events. Direct backup dispatch remains
  a GitHub operator action; direct cleanup still requires the cleanup gate and
  explicit full-scope confirmation.
- Every dispatch targets `main`, carries a safe request ID, and is polled for
  a matching Actions run. A repeated timer event recognizes a run with the
  same request ID rather than dispatching it again; a missing run is reported
  as `missed`.
- Worker logs contain workflow names, request IDs, run IDs, timestamps, and
  sanitized error codes only. They do not log credentials, request bodies,
  database values, or production object names.
- GitHub API requests carry an explicit `User-Agent`; installation-token
  requests declare JSON content. Rejections are reported with GitHub's request
  ID and a sanitized reason category, never the response body.

## Credential setup after review

Create a GitHub App dedicated to this scheduler. Grant it **Actions: read and
write** and **Variables: read**, then install it on only
`adityagupta000/resource_share`. When creating an installation token, the
Worker limits repository access to `resource_share` and omits the permission
override, so the token inherits only the permissions granted to this App.
Do not use a personal access token or a credential installed on other
repositories.

Store `GITHUB_APP_ID`, `GITHUB_INSTALLATION_ID`, and
`GITHUB_APP_PRIVATE_KEY` as Cloudflare Worker secrets. Never add them to this
repository or `wrangler.toml`. Configure credentials through a reviewed operator deployment; repository configuration does not prove a live installation.

## Read-only probe validation

1. Keep `SCHEDULER_MODE=probe` and the probe-only cron in `wrangler.toml`.
2. Deploy the Worker only after the GitHub App is installed on this repository.
3. Observe one offset timer event in Worker logs and the corresponding
   `Hosted scheduler probe` run on `main`. The workflow log should contain only
   `event`, `timestamp`, and `sha`.
4. If the Worker cannot observe the corresponding run, it reports
   `workflow_run_not_observed` with no production dispatch. The local tests
   exercise both the confirmed and missed-run paths. A live missed-run experiment is not established here; do not disable the workflow to simulate one because
   that can turn dispatch into an API error rather than a verified missed run.

The local tests exercise the dispatch and missed-run logic with mocked
GitHub responses. A live Cloudflare timer run cannot be claimed until the
repository-scoped App credential is provisioned and the Worker is deployed.

## Production cutover (approval required)

Perform production cutover only through an authorized operator change with verified current gates and targets.

1. Deploy the reviewed workflow gate code to `main`. Confirm the cleanup gate
   is absent or false, `ENABLE_HOSTED_SCHEDULES=true`, the cleanup and
   freshness workflows are active, and no corresponding maintenance run is
   queued or in progress. Missing cleanup gate fails closed. Backup remains a
   manual GitHub workflow.
2. Deploy the Worker with cleanup and freshness UTC triggers only:
   - Cleanup: `47 3 * * *`
   - Freshness: `*/15 * * * *`
     Keep the Worker in `probe` mode while deploying these triggers.
3. Verify that native schedule events are behaving as expected and that no
   maintenance action is queued or running. The Dec 3 scheduled backup and
   cleanup events were skipped despite the previously reported enabled gate;
   investigate the current repository-variable values before cutover.
4. At a quiet point outside all three schedule windows, deploy/set
   `SCHEDULER_MODE=external` while `HOSTED_SCHEDULER_MODE` is not `external`.
   The Worker remains unable to dispatch production jobs, so native schedules
   remain the only active scheduler. Confirm no Worker dispatch and drain any
   queued/running work before proceeding.
5. Recheck cleanup and freshness queues/runs. Set
   `HOSTED_SCHEDULER_MODE=external` only after that check. This is the
   cutover: native schedule jobs skip and the Worker may dispatch freshness
   while `ENABLE_HOSTED_SCHEDULES=true`. The Worker has no backup mapping and
   cannot schedule it. Cleanup remains skipped until
   `ENABLE_HOSTED_CLEANUP=true`; that value requires separate scope and
   execution approval.
6. For accepted scheduling proof, correlate each cleanup/freshness timer's
   `dispatch_confirmed` request ID and scheduled timestamp with the matching
   GitHub `workflow_dispatch` run ID on `main`. Verify workflow success,
   SHA, target checks, and freshness result/alert behavior. Cleanup has no
   dispatch proof while its gate is false. Backup proof is a separate
   operator-initiated `workflow_dispatch`; verify the resulting pair and
   protected retention. Once cleanup policy and exact scope are approved,
   repeat fresh preflight and obtain separate execution approval before
   enabling cleanup and verifying its row/object effects and survivors. A
   timer correlation plus `workflow_dispatch` is proof only if the owner
   accepts Cloudflare as the recurring scheduler.

The backup/cleanup concurrency group remains non-cancelling with `queue: max`;
the backup's protected pair, production target checks, cleanup's disabled audit
purge, and freshness notification behavior are unchanged.

## Rollback

1. Pause the Worker or restore `SCHEDULER_MODE=probe` and the probe-only cron.
   Confirm that no Worker dispatch is queued and no corresponding GitHub run
   is queued or in progress. A dispatch already accepted by GitHub is not
   canceled by pausing the Worker.
2. Set `HOSTED_SCHEDULER_MODE` to a value other than `external`. This disables
   subsequent Worker production dispatches and re-enables native scheduled
   jobs. Keep `ENABLE_HOSTED_CLEANUP` false until separately approved.
3. Leave `ENABLE_HOSTED_SCHEDULES` unchanged unless a separate operator
   decision requires pausing all scheduled production maintenance. Wait for
   any already queued shared-concurrency work to finish or be skipped before
   declaring rollback complete.

Do not enable both production schedulers concurrently. If native GitHub cron
resumes during external mode, the workflow-level mode gate prevents its
maintenance job from running.

## Local checks

Run `npm run test:external-scheduler` to exercise safe dispatch, global and
cleanup-specific gates, duplicate recognition, and missed-run behavior without
contacting GitHub or production.

## Dispatch guarantees and current uncertainty

`src/index.mjs#runScheduledEvent` derives a request ID from the planned task
and scheduled time, searches matching workflow titles/default branch, then
dispatches if no matching run is observed. Defaults poll up to 12 times with
5,000 ms intervals. These are configured observation limits, not a delivery
deadline guarantee. Duplicate recognition depends on GitHub run visibility;
there is no durable global timer lock or proof of exactly-once dispatch across
simultaneous Workers. A missed observation is reported rather than converted
into a fabricated success. Tests mock API/token/polling behavior; a live
deployed credential, actual timers and recurring maintenance effects remain
separate operational evidence. Historical one-time backup correlation does
not establish current recurring cleanup or backup freshness.

Production mode, GitHub gate values, installation permissions and private
ingress restrictions are not established by this file. Backups remain manual
in the current mapping. Revisit scheduling only with measured delivery needs,
verified operator requirements and preserved target/concurrency guards.
