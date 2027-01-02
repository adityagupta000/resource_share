# Testing

[Test populations](#configuration-test-populations-and-boundaries) · [Real PostgreSQL recipe](#real-postgresql-verification-on-windows-powershell) · [Historical results](#historical-accepted-verification--2027-01-01) · [Current results](#current-local-verification--2027-01-01)

CampusConnect uses Jest for automated tests and Playwright for browser-based
end-to-end tests. Test files are grouped under `tests/api/`, `tests/lib/`,
`tests/components/`, `tests/integration/`, `tests/security/`,
`tests/performance/`, `tests/regression/`, `tests/smoke/`, and `tests/uat/`.

## Choose a check

| Suite        | Scope                                  | Entry point                                            |
| ------------ | -------------------------------------- | ------------------------------------------------------ |
| Jest         | Unit and integration groups            | `npm run test:ci` produces coverage and Jest reports   |
| Auth runtime | Runtime-specific authentication tests  | `npm run test:auth-runtime`                            |
| Chromium     | Browser flows with an app and database | Windows disposable stack or configured E2E environment |
| Security     | Route checks and expected outcomes     | [Security testing](SECURITY_TESTING.md)                |
| Performance  | Local comparisons and measurements     | [Performance evidence](LOAD_TESTING_PERFORMANCE.md)    |

## Requirements

- Node.js 22.13 or newer
- npm 10 or newer
- A synchronized `package-lock.json` (install with `npm ci`)

## Commands

```bash
npm ci
npm test
npm run test:ci
npm run test:auth-runtime
npm run typecheck
npm run lint
```

Run a focused Jest group with `npm run test:api`, `npm run test:lib`,
`npm run test:components`, or `npm run test:integration`. Use
`npm run test:coverage` for a local coverage report.

Playwright tests are separate:

```bash
npx playwright install chromium
npm run test:e2e
```

The E2E suite needs the application environment and database configured before
the app starts. It is not part of the default GitHub Actions job.

On Windows with Docker Desktop, run the full Chromium suite against a fresh,
disposable database, upload volume, app, and Mailpit instance with:

```powershell
npm run test:e2e:disposable
```

The command generates private test credentials outside the repository, enables
the database-backed E2E fixtures, runs tests serially, and removes only its
uniquely named Compose project and temporary directory. Invoke the same command
again for a second clean run; it does not use or alter the default Compose
project or its volumes.

`npm run test:ci` writes coverage and Jest reports under `test-reports/`.
Generated reports and build output are not source files and are excluded from
linting.

## Release commands

```bash
npm ci
npm audit --audit-level=low
npm run lint
npm run typecheck
npm run test:ci
npm run test:auth-runtime
npm run build
docker compose -f compose.yaml config --quiet
```

## Configuration, test populations and boundaries

The [complete per-file inventory](../tests/README.md#complete-tracked-test-file-inventory)
names every tracked test's purpose. `jest.config.js` uses `next/jest`, jsdom,
`tests/setup.ts`, aliases and a mapped `tests/mocks/jose.ts`; test-specific
Node environments can override jsdom. Its `testMatch` includes TypeScript
`*.test.ts`/`*.test.tsx`, not Playwright specs or JavaScript test files.
`jest.jwt.config.cjs` uses Node and real jose transforms for selected auth
runtime files; it overlaps default Jest and is not an additional disjoint
population. `external-scheduler/test/index.test.mjs` uses Node's test runner
with mocked GitHub responses. Default Jest discovered suites can be gated by
explicit database flags: a gated test is not a failed test or a database pass.

| Logical group                             | What is real and what is mocked                                                                                  | Expected evidence and limits                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| API                                       | Real handler validation/wrappers with test-selected SQL, auth, storage/mail mocks                                | Status, field projection, early denial, compensation calls; not persisted-state proof                  |
| Library                                   | Pure utilities plus temporary filesystem/stream tests; dependency mocks where declared                           | Escaping, file bounds, logging, quota expiry/capacity and helper behavior                              |
| Components/hooks                          | React Testing Library/jsdom, mocked navigation/fetch as declared                                                 | Form state, draft preservation, error handling, filters and dialogs; not complete device accessibility |
| Server pages                              | Mocked query/role/preview dependencies in `tests/app/`                                                           | Guard order, permitted projections, generated pagination and empty states                              |
| Integration                               | Disposable initialized PostgreSQL and real app SQL; individual tests still mock SMTP or requests where specified | Session/role/constraint/transaction behavior; not a live hosted deployment                             |
| Security/regression/smoke/UAT/performance | Assertions in their named files; not automatically external penetration/load testing                             | Specific simulated contracts/thresholds only; names do not establish production coverage               |
| Browser                                   | Production-mode app, fresh PostgreSQL, upload volume, Mailpit, real Chromium                                     | Selected full workflows, pagination and file access; test helpers seed/sign synthetic users            |
| Scheduler                                 | Node runner with mocked API responses                                                                            | Dispatch gates, duplicate recognition, errors and missed-run handling; no live timer proof             |

Run the JavaScript logging test explicitly; it is not part of default discovery:

```powershell
npx jest --runInBand --testMatch '**/tests/scripts/seed-admin-logging.test.js'
```

## Real PostgreSQL verification on Windows PowerShell

Use PowerShell 7, Node/npm prerequisites, Docker Compose and OpenSSL on PATH.
Run from an isolated clean clone with no personal `.env*`, local SQL or
production credentials. This is the supported local verification recipe;
the CI workflow has its own Bash implementation. Do not assume translated
Linux/macOS commands were verified. Keep generated private files out of Git
and Docker build contexts.

First run the default checks before any production build creates a standalone
package tree:

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run test:ci
npm run test:auth-runtime
npm run test:external-scheduler
```

Prepare a uniquely named database project. Clear inherited fixture settings
in this shell; these are process-only changes. Inspect exit codes after each
native command and stop on error (PowerShell does not automatically throw for
every nonzero native exit).

```powershell
Get-ChildItem Env: | Where-Object {
  $_.Name -match '^(DATABASE_URL|DB_|JWT_|AUTH_|AWS_|R2_|S3_|TOKEN_|UPLOAD_STORAGE|PHASE|PRIVATE_UPLOADS|ACCESS_MATRIX|CAMPUSCONNECT_REQUIRE|APP_|SMTP_|MAILPIT_)'
} | ForEach-Object { Remove-Item ('Env:' + $_.Name) }
$testRoot = Join-Path $env:TEMP ('campus-doc-check-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $testRoot | Out-Null
$testEnv = Join-Path $testRoot 'fixture.env'
node scripts/generate-secrets.js --output-file $testEnv
if ($LASTEXITCODE) { throw 'Fixture generation failed' }
Get-Content $testEnv | ForEach-Object {
  if ($_ -match '^([A-Z][A-Z0-9_]*)=(.*)$') {
    [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
  }
}
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
$listener.Start(); $env:DB_TEST_PORT = "$($listener.LocalEndpoint.Port)"; $listener.Stop()
$project = 'cc-doc-check-' + [guid]::NewGuid().ToString('N').Substring(0,12)
$certs = Join-Path $testRoot 'certs'
New-Item -ItemType Directory $certs | Out-Null
Set-Content "$certs/ext.cnf" 'subjectAltName=DNS:localhost'
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$certs/ca.key" -out "$certs/ca.crt" -days 2 -subj '/CN=Disposable test CA'
openssl req -newkey rsa:2048 -nodes -keyout "$certs/server.key" -out "$certs/server.csr" -subj '/CN=localhost'
openssl x509 -req -in "$certs/server.csr" -CA "$certs/ca.crt" -CAkey "$certs/ca.key" -CAcreateserial -out "$certs/server.crt" -days 2 -extfile "$certs/ext.cnf"
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$certs/untrusted.key" -out "$certs/untrusted.crt" -days 2 -subj '/CN=Unrelated test CA'
$env:PHASE03_TEST_TLS_DIR = $certs
$compose = @('compose','--env-file',$testEnv,'-p',$project,'-f','compose.yaml',
  '-f','.compose.integration.yaml','-f','.compose.tls.integration.yaml')
docker @compose up -d --wait --wait-timeout 180 db
if ($LASTEXITCODE) { throw 'Database readiness failed; inspect project logs' }
$env:DB_HOST='127.0.0.1'; $env:DB_PORT=$env:DB_TEST_PORT
$env:DB_NAME='campusconnect_demo'; $env:DB_USER='campusconnect'; $env:DB_SSL='false'
$env:DB_APP_USER='campusconnect_app_login'
$env:DB_CRON_USER='campusconnect_cron_login'
$env:DB_BACKUP_USER='campusconnect_backup_login'
$env:DB_ADMIN_ACTIONS_USER='campusconnect_admin_actions_login'
$env:CAMPUSCONNECT_REQUIRE_POSTGRES_INTEGRATION='true'
$env:PHASE01_INTEGRATION_DB='true'
$env:PHASE02_SESSION_TOKEN_DIGEST_DB='true'
$env:PHASE03_ROLE_INTEGRATION_DB='true'
$env:PHASE03_TLS_INTEGRATION_DB='true'
$env:PHASE07_INTEGRATION_DB='true'
$env:PRIVATE_UPLOADS_DATABASE_TEST='true'
$env:ACCESS_MATRIX_INTEGRATION_DB='true'
$env:PHASE03_TEST_DB_CA_FILE="$certs/ca.crt"
$env:PHASE03_TEST_DB_INVALID_CA_FILE="$certs/untrusted.crt"
$env:UPLOAD_STORAGE_DIR=Join-Path $testRoot ('campus-private-integration-' + [guid]::NewGuid().ToString('N'))
try {
  npm run test:integration -- --json --outputFile="$testRoot/postgres.json"
  if ($LASTEXITCODE) { throw 'Integration failed' }
  node scripts/verify-required-postgres-suites.js "$testRoot/postgres.json"
  if ($LASTEXITCODE) { throw 'Required-suite verification failed' }
  npm run test:auth-runtime -- --json --outputFile="$testRoot/auth-real.json"
  if ($LASTEXITCODE) { throw 'Real auth failed' }
} finally {
  docker @compose down --volumes --remove-orphans
}
```

The private-upload child must initially **not exist**; the suite creates it.
The `campus-private-integration-` name is also a safety precondition. Trusted
localhost CA and unrelated CA fixtures exercise accepted and rejected TLS,
while most fixture clients intentionally use loopback plaintext. Role login
passwords come from the generated fixture, not copy-pasted examples. Those
legacy `PHASE*` environment names are actual test interfaces, not additional
production features. The required-suite verifier checks the eight mandatory
report paths; also inspect individual JSON assertion statuses because a
report containing skipped assertions must not be described as fully executed.

After preserving redacted logs/results, verify project labels with `docker ps
-a`, `docker volume ls` and `docker network ls`. Delete only this run's generated
env/certificate files after checking resolved paths stay inside `$testRoot`.
Keep useful logs, images and caches; never globally prune. On failed startup,
run project-specific teardown using the same files/env/project. Do not delete
an unknown persistent database to recover a test fixture.

## Browser and build verification

The real-admin maintenance-history range-picker case uses the existing live
GitHub history loader. Outcome charts are required when the workflow tables
contain runs, and their accessible totals must match those rows. When history
is empty or unavailable, the case requires the explicit empty/unavailable
message and no chart; `Run outcomes` appears only when at least one workflow
has runs. This preserves the UI contract without assuming GitHub always
returns non-empty data. Range selection, calendar focus, responsive layouts,
deadlines, one-worker execution and zero retries remain unchanged.

Run only this case with the disposable fixture:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/run-e2e-disposable.ps1 -Grep 'a real Admin sees the same range picker over the existing run loader' -KeepTempOnFailure
```

Targeted verification on 2027-01-02: this command ran one Chromium test,
with **1 passed, 0 failed and 0 skipped** (16.1 seconds). Live history
contained 9 backup runs and 10 cleanup runs, so this execution exercised
the chart-present path. Empty/unavailable handling was not exercised by
this run. No other test suites were rerun for this correction.

`playwright.config.ts` defines Chromium, Firefox, WebKit and two mobile
projects, with external-base-URL support or a local dev server. The Windows
disposable entry point intentionally selects Chromium, one worker, no retries,
and the existing test deadlines. It generates fresh database/storage volumes,
Mailpit, test accounts and signing material; do not inject unrelated JWT/DB/app
variables. Before invoking it, clear all keys loaded from the previous fixture
env plus `APP_*`, `SMTP_*`, `MAILPIT_*`, DB/cloud/auth/test keys as above.

```powershell
npm run build
npm audit --audit-level=low
npx playwright install chromium
npm run test:e2e:disposable
```

The runner validates builds using BuildKit cache, starts with `--no-build`,
and tears down its own project/temporary directory. It overrides Playwright
reporting/output, so do not expect the normal configured HTML/JSON/JUnit E2E
reports to survive that command. `npm run test:ci` separately generates Jest
HTML, JUnit, LCOV and coverage JSON under ignored `test-reports/`. A fresh clone
does not include previously generated reports. No test needs committed coverage.

## Read-only database catalog checks

With only the disposable project running, use `docker @compose exec -T db psql
-U campusconnect -d campusconnect_demo -v ON_ERROR_STOP=1` and feed SQL through
stdin. These checks require no ignored helper script:

```sql
SELECT version();
SELECT migration_name FROM public.campusconnect_schema_migrations ORDER BY 1;
SELECT * FROM public.campusconnect_migration_state;
SELECT n.nspname, c.relname, x.conname, pg_get_constraintdef(x.oid)
FROM pg_constraint x JOIN pg_class c ON c.oid=x.conrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname IN ('auth','public') ORDER BY 1,2,3;
SELECT schemaname,tablename,indexname,indexdef FROM pg_indexes
WHERE schemaname IN ('auth','public') ORDER BY 1,2,3;
SELECT n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid)
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE NOT t.tgisinternal AND n.nspname IN ('auth','public') ORDER BY 1,2,3;
```

Compare the result to [Architecture](ARCHITECTURE.md#database-catalog-reference).
The tracked `scripts/verify-hosted-role.sql` and real role integration suite
check grants with actual logins; filename presence alone does not establish
those grants. Catalog inspection, sequential tests and concurrent races are
different forms of evidence. [Performance](LOAD_TESTING_PERFORMANCE.md)
contains the self-contained optional benchmark procedure.

## Historical accepted verification — 2027-01-01

Source `982e7a9615473dbbf95c38e679cfdbeb6b04566d`, subsequently merged with
identical tree into `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`. Windows,
Node 26.15.1/npm 11.4.2; Docker 29.10.2/Compose 5.8.1; fresh PostgreSQL 17.12
TLS/private-storage fixtures and Chromium. Each duration below is monotonic
whole-command wall time, not Jest-reported or PostgreSQL execution time.
Browser time includes runner setup/build/readiness/teardown. Dependencies
were physically reused from a lockfile-matched npm-ci installation.

| Command                                      | Historical result              | Wall seconds |
| -------------------------------------------- | ------------------------------ | -----------: |
| `npm run typecheck`                          | Passed                         |       15.432 |
| `npm run lint`                               | Passed                         |       13.823 |
| `npm test`                                   | 1,016 passed; 61 DB-gated      |       78.272 |
| `npm run test:ci`                            | 1,016 passed; 61 DB-gated      |       77.833 |
| `npm run test:auth-runtime` without DB flags | 92 passed; 7 DB-gated          |        6.054 |
| `npm run test:integration` with all flags    | 107 passed, none skipped       |       44.507 |
| Required PostgreSQL report verifier          | 8 suites verified              |        0.105 |
| `npm run test:auth-runtime` with DB          | 99 passed, none skipped        |        7.428 |
| `npm run test:external-scheduler`            | 14 passed                      |        0.597 |
| `npm run build`                              | Passed                         |       31.006 |
| `npm audit`                                  | Zero reported advisories       |        2.927 |
| `npm run test:e2e:disposable`                | 114 passed, none skipped/unrun |      242.403 |

These populations overlap and must not be summed. The 61 default gated tests
were exercised in the real database run; the seven auth-gated tests were
exercised in real auth. Timing changes across runs can reflect filesystem,
CPU/cache, Docker export, registry and external GitHub history availability,
not necessarily application regressions. Historical logs support these results;
new documentation verification is recorded separately below.

## Coverage interpretation and troubleshooting

Coverage configuration is `collectCoverageFrom` in `jest.config.js`: application,
components, library and hooks JS/TS, excluding declarations, dependencies,
build, coverage and test directories. Reported coverage is instrumentation
reach for the files included by that run, not complete correctness/security.
For every metric use `covered / total × 100`, from generated
`test-reports/coverage/coverage-summary.json`, with the reporter's truncation
to two decimal places. Statements, lines, functions and branches have different
denominators. Default/coverage/auth/database results are not additive.

Known observations: PostgreSQL Jest sometimes warns about delayed shutdown
and exits naturally; its cause remains open. Running auth after a generated
`.next/standalone/package.json` can produce a duplicate-package warning;
run auth before build in a clean fixture. Turbopack can reject a node_modules
junction pointing outside the checkout; use a physical lockfile install.
Historical Lost & Found/history browser failures have unconfirmed causes;
later successful controlled/full runs do not prove those causes resolved.
One cancelled startup had a confirmed inherited `APP_PORT`/`APP_URL` mismatch
against the generated readiness port and executed zero browser tests. Clearing
the external fixture variables corrected it without application, test or
runner changes. Keep failure/skip/cancelled/not-triggered states separate.

## Current local verification — 2027-01-01

Verified application/database/runner content from `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`; the separately invoked JavaScript logging test matches correction `f08244b`. Documentation changes do not alter application runtime inputs. This is a separate fresh controlled checkout, not the historical run above. Windows, Node 26.15.1, npm 11.4.2, Docker 29.10.2, Compose 5.8.1, PostgreSQL 17.12, generated TLS/private-storage fixtures and Chromium. Lockfile installation completed with 785 packages added/792 audited in 56.740 command-wall seconds. These npm counts describe this dependency state, not application modules or test coverage.

Each entry below exited zero. Times are Stopwatch whole-command wall seconds; PostgreSQL startup/teardown are separate, auth/DB framework durations can be smaller, and browser includes cached build validation, startup, readiness, tests and teardown. Existing assertions, workers, limits, retries and deadlines were preserved.

| Command                                                                          | Result                                                          | Wall seconds |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------- | -----------: |
| `npm run typecheck`                                                              | Passed                                                          |       15.124 |
| `npm run lint`                                                                   | Passed                                                          |       14.494 |
| `npm test`                                                                       | 1016 passed; 0 failed; 61 database-gated                        |       97.108 |
| `npm run test:ci`                                                                | 1016 passed; 0 failed; 61 database-gated                        |      102.543 |
| `npm run test:auth-runtime (standard)`                                           | 92 passed; 0 failed; 7 database-gated                           |       10.005 |
| `npm run test:external-scheduler`                                                | 14 passed; none skipped                                         |        1.275 |
| `npm audit --json`                                                               | Zero reported advisories                                        |        2.720 |
| `npm run test:integration (all fixture flags)`                                   | 107 passed; 0 failed; 0 database-gated                          |       43.634 |
| `node scripts/verify-required-postgres-suites.js <report>`                       | 8 required suites verified; individual assertions have no skips |        0.185 |
| `npm run test:auth-runtime (real DB)`                                            | 99 passed; 0 failed; 0 database-gated                           |       16.438 |
| `npm run build`                                                                  | Passed                                                          |       28.659 |
| `npm run test:e2e:disposable`                                                    | 114 passed; none failed/skipped/unrun                           |      341.285 |
| `npx jest --runInBand --testMatch '**/tests/scripts/seed-admin-logging.test.js'` | 1 passed; 0 failed; 0 database-gated                            |       16.528 |

The standalone JavaScript logging test initially failed because its assertion double-stringified an already JSON-encoded console message, then passed after reading emitted messages directly with every event/code/run-ID and secret-redaction assertion retained. It remains outside default TypeScript test discovery and is not added to the 1,016 default count. No application/logger change was needed. Default and coverage runs each have 109 passed/9 gated suites; real PostgreSQL has 12 passed suites/107 tests, and real auth 10 passed suites/99 tests. Do not sum these overlapping populations.

### Generated coverage denominators

`npm run test:ci -- --json --outputFile=<external-report>` generated `coverage-summary.json` for the configuration described above. Each percentage is reporter-truncated to two decimals from covered/total × 100, not rounded to claim additional reach. `branchesTrue` has a zero denominator and is not used as a project metric.

| Metric     | Covered | Total | Calculation       | Reported percent |
| ---------- | ------: | ----: | ----------------- | ---------------: |
| statements |    4232 |  8526 | 4232 / 8526 × 100 |           49.63% |
| lines      |    4064 |  8145 | 4064 / 8145 × 100 |           49.89% |
| functions  |     576 |  1472 | 576 / 1472 × 100  |           39.13% |
| branches   |    2460 |  5617 | 2460 / 5617 × 100 |           43.79% |

This instrumentation population excludes declarations/build/dependencies/tests per `collectCoverageFrom`; unexecuted branches and untested operational/production conditions remain. The generated per-file report defines the actual included population; it is reproducible with the command, not shipped as a committed snapshot. The PostgreSQL delayed-shutdown warning remained and the process exited naturally. Tooling NO_COLOR/FORCE_COLOR warnings remained unsuppressed. No new production deployment, hosted backup freshness check or full off-host recovery drill was performed.
