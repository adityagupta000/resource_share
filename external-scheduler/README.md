# CampusConnect external workflow scheduler

This Cloudflare Worker is a reviewable alternative to GitHub's native cron
triggers. It dispatches the existing maintenance workflows on `main`; it does
not implement backup, cleanup, or freshness checks itself.

## Safe defaults

- `wrangler.toml` starts in `SCHEDULER_MODE=probe` with only the offset probe
  cron enabled.
- The probe dispatches only `hosted-scheduler-probe.yml`. That workflow has no
  secrets, production connection, checkout, or write permission, and prints
  only the event, UTC timestamp, and commit SHA.
- Production dispatches require both GitHub repository variables:
  `ENABLE_HOSTED_SCHEDULES=true` and `HOSTED_SCHEDULER_MODE=external`.
- The existing maintenance workflows also enforce those variables for
  automated `workflow_dispatch` events. Their ordinary operator dispatches
  retain their previous behavior.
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
repository or `wrangler.toml`. Configure the app after the PR has been reviewed;
no credential or live dispatch is part of this PR.

## Read-only probe validation

1. Keep `SCHEDULER_MODE=probe` and the probe-only cron in `wrangler.toml`.
2. Deploy the Worker only after the GitHub App is installed on this repository.
3. Observe one offset timer event in Worker logs and the corresponding
   `Hosted scheduler probe` run on `main`. The workflow log should contain only
   `event`, `timestamp`, and `sha`.
4. If the Worker cannot observe the corresponding run, it reports
   `workflow_run_not_observed` with no production dispatch. The local tests
   exercise both the confirmed and missed-run paths. A live missed-run test
   is not part of this PR; do not disable the workflow to simulate one because
   that can turn dispatch into an API error rather than a verified missed run.

The PR's local tests can prove the dispatch and missed-run logic with mocked
GitHub responses. A live Cloudflare timer run cannot be claimed until the
repository-scoped App credential is provisioned and the Worker is deployed.

## Production cutover (approval required)

Do not perform these steps until the PR is reviewed and the owner explicitly
approves activation.

1. Confirm the production gate is intentionally `true`, all three existing
   maintenance workflows are enabled on `main`, and no corresponding
   maintenance run is queued or in progress.
2. Update the Worker schedule to the existing UTC times:
   - Backup: `17 2 * * *`
   - Cleanup: `47 3 * * *`
   - Freshness: `*/15 * * * *`
3. Deploy with `SCHEDULER_MODE=external` while
   `HOSTED_SCHEDULER_MODE` is not `external`. The Worker will not dispatch
   production jobs yet; native schedules remain active.
4. At a quiet point outside all three schedule windows, recheck for queued or
   running maintenance actions, then set the repository variable
   `HOSTED_SCHEDULER_MODE=external`. This is the cutover: native scheduled jobs
   skip, and Worker-dispatched jobs run only while
   `ENABLE_HOSTED_SCHEDULES=true`.
5. Observe one successful backup, cleanup, and freshness dispatch on `main`.
   Verify each workflow's normal production target checks and resulting
   evidence before considering the cutover complete.

The backup/cleanup concurrency group remains non-cancelling with `queue: max`;
the backup's protected pair, production target checks, cleanup's disabled audit
purge, and freshness notification behavior are unchanged.

## Rollback

1. Pause the Worker or deploy it in `probe` mode and confirm that no production
   dispatch is queued or in progress.
2. Set `HOSTED_SCHEDULER_MODE` to a value other than `external`. This disables
   Worker production dispatches and re-enables native scheduled jobs.
3. Leave `ENABLE_HOSTED_SCHEDULES` unchanged unless a separate operator
   decision requires pausing all scheduled production maintenance.

Do not enable both production schedulers concurrently. If native GitHub cron
resumes during external mode, the workflow-level mode gate prevents its
maintenance job from running.

## Local checks

Run `npm run test:external-scheduler` to exercise safe dispatch, gate, duplicate
recognition, and missed-run behavior without contacting GitHub or production.
