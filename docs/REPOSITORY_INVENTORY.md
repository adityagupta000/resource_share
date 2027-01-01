# Tracked Repository Inventory

## Verified current tree

At source base `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`, `git ls-tree -r --name-only <sha>` reports 516 tracked paths. Documentation edits do not add or remove tracked files. These are repository paths, not installed dependencies, ignored local files, Git history size or Docker disk usage.

| Top-level location  | Tracked paths |
| ------------------- | ------------: |
| .github/            |             7 |
| Root files          |            31 |
| app/                |            66 |
| components/         |           108 |
| database/           |            31 |
| docs/               |            30 |
| external-scheduler/ |             4 |
| hooks/              |             4 |
| lib/                |            49 |
| public/             |             8 |
| scripts/            |            29 |
| tests/              |           149 |

`app/` contains pages/layouts and route handlers; `components/` contains feature interaction and reusable primitives; `lib/` holds authentication, SQL, storage, validation, pagination, preview and maintenance helpers. `database/init/` and `database/migrations/` hold bootstrap and forward SQL. Root Dockerfiles/Compose files and Windows scripts are the supported operational entry points; the empty `docker/` directory is not a missing deployment implementation. `scripts/` includes reset, backup, restore, migration, scheduler and verification assets. [Testing](TESTING_FRAMEWORK.md) and [the per-file test inventory](../tests/README.md) describe every discovered suite.

### Generated artifacts and historical cleanup

The accepted cleanup changed tracked paths from 537 to 516 by removing 21 generated reports/results from the index. Original local copies were retained; this did not remove source generators, historical operational reports or reset SQL. Sum original blob sizes with `git cat-file -s 7635281bbd66165922917aa48becbf1e272dce3e:<path>` for the 21 removed paths from `git diff --name-only --diff-filter=D 7635281bbd66165922917aa48becbf1e272dce3e 982e7a9615473dbbf95c38e679cfdbeb6b04566d`. The sum is 3,576,250 bytes. MiB = 3,576,250 / 1,048,576 = 3.410577774…, rounded to 3.410578 MiB. File reduction = 21 / 537 × 100 = 3.910614525…%, rounded to 3.910615%. These are historical current-tree blob/count measurements, not Git-history, clone-size or build-time savings.

`npm run test:ci` regenerates coverage, HTML and JUnit under `test-reports/`; CI uploads that generated directory. The disposable Playwright runner overrides output to its private temporary artifacts directory and removes it during teardown, so `.last-run.json` is not normally recreated at the root default path. Reports are outputs rather than required clone inputs. `next-env.d.ts`, operational SQL, Windows helpers, sample PDF, migrations and historical `scripts/reports/` remain deliberately tracked. `.tsupgrader/` is absent from this current tracked tree. Neither broad ignore rules nor generated status alone proves a file is safe to delete.

Local `.env*` values, uploads, dependency/build directories, exports and investigation-only SQL are not part of a fresh clone. `scripts/benchmark-search.sql` and `scripts/verify-db.sql` are optional local-only files, ignored and untracked. No public procedure here requires them: use the tracked [performance reproduction](LOAD_TESTING_PERFORMANCE.md) and [catalog verification SQL](TESTING_FRAMEWORK.md). Root export ignore patterns are anchored to generated export names, not all documentation.

## Historical inventory snapshot

The remainder is retained as an older, undated snapshot with an unrecorded source SHA. Its counts, lists, versions, branch state and retained-output decisions describe that snapshot only. They are superseded for current use by the verified inventory and canonical references above. Historical failures remain observations, not current pass claims.

- [Scope and evidence](#scope-and-evidence) · [Repository shape](#repository-shape) · [Framework and application entry points](#framework-and-application-entry-points)
- [UI generation and compatibility surfaces](#ui-generation-and-compatibility-surfaces) · [Scripts and operations](#scripts-and-operations) · [Tests and validation wiring](#tests-and-validation-wiring)
- [Configuration and deployment files](#configuration-and-deployment-files) · [Cleanup candidate and decisions](#cleanup-candidate-and-decisions)

## Scope and evidence

This inventory was generated from `git ls-files` in the current `security-audit`
worktree, before adding this document: 422 tracked paths. It describes the
tracked file set, not a clean checkout: at that snapshot, 176 tracked paths were
modified and 41 paths were untracked. Those untracked paths are excluded from
file counts and lists; they include `app/api/health/ready/route.ts` and
additional E2E specs that the disposable runner can execute. The entry-point
and tooling notes were checked against the current working-tree files.

The capture date and source SHA were not recorded. Treat all counts, branch
references, and wording such as “current” in this inventory as historical, not
as a description of the review base
`381ee0ea20391b1f442e1a8e08072c0b5437a604`. In particular, the obsolete
one-command verification runner listed later in this snapshot has since been
removed because its referenced SQL files were absent.

No saved unused-code report or `knip`/`depcheck` script was found. Static
unused-counts should therefore be treated as leads, not proof.

## Repository shape

Tracked paths by top-level location:

- `app/`: 57
- `components/`: 96
- `database/`: 22
- `docs/`: 18
- `external-scheduler/`: 4
- `hooks/`: 4
- `lib/`: 38
- `public/`: 4
- `scripts/`: 28
- `tests/`: 88
- `test-reports/`: 20
- `.github/`: 7
- `.tsupgrader/`: 4
- Root-level files and configs: 31
- `test-results/`: 1

The tracked source also includes `README.md`, `AGENTS.md`,
`runtime-validation-report.md`, deployment scripts, Docker/Compose definitions,
environment templates, and the npm lockfile. The database directory contains
21 SQL files (nine initialization files and twelve migrations) plus
`database/postgres-entrypoint.sh`.

## Framework and application entry points

The project installs Next.js 16.4.6, React 19.3.1, and Tailwind CSS 4.1.9.
It uses the App Router under `app/`; there is no tracked Pages Router. The
installed Next.js 16 docs define `route.ts` as an App Router Route Handler and
`proxy.ts` as the root Proxy convention; this repository uses both.
The current package manifest has 59 direct runtime dependencies and 26 direct
development dependencies.

- 28 API Route Handlers are under `app/api/`.
- One additional Route Handler is `app/auth/callback/route.ts`.
- 21 page files are under `app/`.
- Two layouts are tracked: the root `app/layout.tsx` and
  `app/(dashboard)/layout.tsx`.
- Route groups, dynamic segments, and a catch-all are used, including
  `app/(dashboard)/...`, `[id]`, and `[...path]`.

### API Route Handler files

- `app/api/analytics/vitals/route.ts`
- `app/api/assignments/route.ts`
- `app/api/assignments/[id]/route.ts`
- `app/api/auth/confirm/route.ts`
- `app/api/auth/resend-confirmation/route.ts`
- `app/api/auth/reset-password/route.ts`
- `app/api/auth/reset-password/confirm/route.ts`
- `app/api/auth/session/route.ts`
- `app/api/auth/signin/route.ts`
- `app/api/auth/signout/route.ts`
- `app/api/auth/signup/route.ts`
- `app/api/claims/route.ts`
- `app/api/claims/[id]/route.ts`
- `app/api/feedback/route.ts`
- `app/api/files/[id]/route.ts`
- `app/api/health/route.ts`
- `app/api/lost-items/route.ts`
- `app/api/lost-items/[id]/route.ts`
- `app/api/lost-items/messages/route.ts`
- `app/api/profile/route.ts`
- `app/api/profile/revalidate/route.ts`
- `app/api/resources/route.ts`
- `app/api/resources/[id]/route.ts`
- `app/api/resources/[id]/download/route.ts`
- `app/api/resources/[id]/preview/route.ts`
- `app/api/resources/[id]/ratings/route.ts`
- `app/api/upload/route.ts`
- `app/api/uploads/[...path]/route.ts`

### Page files

- Root page: `app/page.tsx`.
- Dashboard route group:
  `app/(dashboard)/admin/page.tsx`,
  `app/(dashboard)/assignments/create/page.tsx`,
  `app/(dashboard)/assignments/page.tsx`,
  `app/(dashboard)/dashboard/page.tsx`,
  `app/(dashboard)/feedback/create/page.tsx`,
  `app/(dashboard)/feedback/page.tsx`,
  `app/(dashboard)/lost-and-found/[id]/page.tsx`,
  `app/(dashboard)/lost-and-found/page.tsx`,
  `app/(dashboard)/lost-and-found/post/page.tsx`,
  `app/(dashboard)/profile/page.tsx`,
  `app/(dashboard)/resources/[id]/page.tsx`,
  `app/(dashboard)/resources/page.tsx`,
  `app/(dashboard)/resources/preview/[id]/page.tsx`, and
  `app/(dashboard)/resources/upload/page.tsx`.
- Authentication pages: `app/auth/error/page.tsx`,
  `app/auth/forgot-password/page.tsx`, `app/auth/login/page.tsx`,
  `app/auth/reset-password/page.tsx`, `app/auth/sign-up/page.tsx`, and
  `app/auth/sign-up-success/page.tsx`.
- Callback handler: `app/auth/callback/route.ts`.

The root layout mounts the theme provider, page error boundary, and Sonner
toaster. The dashboard route-group layout performs user/profile loading and
mounts the dashboard sidebar. `proxy.ts` performs the configured request
prechecks and header handling; route handlers and server components remain
separate authorization/data-access boundaries.

### Dynamic loading

Production `import()` call sites found in tracked application code:

- `components/error-boundary.tsx`: lazy-loads error reporting.
- `components/theme-provider.tsx`: lazy-loads Web Vitals initialization.
- `components/resources/resource-detail.tsx` and
  `components/resources/resource-preview.tsx`: lazy-load the PDF viewer.
- `app/(dashboard)/lost-and-found/post/page.tsx`: lazy-loads the storage client.
- `lib/storage/local.ts`: lazy-loads Node's `fs/promises`.

`scripts/private-object-storage.js` conditionally requires
`@aws-sdk/client-s3` for the S3 storage path. Tests also use dynamic imports and
`require()` for module isolation/mocking; those are test machinery, not evidence
that a production dependency is unused.

## UI generation and compatibility surfaces

`components.json` declares the shadcn/ui New York style, React Server
Components, Tailwind CSS variables, Lucide icons, and aliases for
`components`, `ui`, `lib`, `utils`, and `hooks`. UI primitives live under
`components/ui/`; the app stylesheet is `app/globals.css`.

The mobile and toast hook implementations are canonical under `hooks/`.
`components/ui/use-mobile.tsx` and `components/ui/use-toast.ts` remain as
compatibility re-exports, so existing generated-UI import paths do not break.
The app root mounts `components/ui/sonner.tsx`; the older
`components/ui/toaster.tsx` still uses the canonical toast hook and remains a
separate compatibility surface.

`lib/supabase/client.ts` is a live compatibility adapter to the self-hosted auth
client, imported by `components/dashboard/sidebar.tsx`; it is not an import of
the Supabase SDK.

## Scripts and operations

### Tracked `scripts/` files in the captured inventory

- `scripts/backup-service.js`
- `scripts/check-backup-freshness.js`
- `scripts/check-drive-retention.js`
- `scripts/cleanup-service.js`
- `scripts/copy-pdf-worker.js`
- `scripts/cron-service.js`
- `scripts/database-connection.js`
- `scripts/delete-all-data.sql`
- `scripts/delete-data.bat`
- `scripts/delete-data.sh`
- `scripts/generate-secrets.js`
- `scripts/generate-secrets.sh`
- `scripts/hosted-db-operator.sh`
- `scripts/manual-backup.sh`
- `scripts/migrate-private-uploads.js`
- `scripts/package-encrypted-backup.js`
- `scripts/private-file-storage.js`
- `scripts/private-object-storage.d.ts`
- `scripts/private-object-storage.js`
- `scripts/restore-backup.sh`
- `scripts/run-e2e-disposable.ps1`
- Legacy one-command verification runner (present in the captured inventory; removed in this review)
- `scripts/seed-admin.js`
- `scripts/verify-backup-objects.js`
- `scripts/verify-hosted-role.sql`
- `scripts/verify-storage-target.js`
- `scripts/reports/verification_20260719_190714.txt`
- `scripts/reports/verification_20260719_190821.txt`

### External scheduler

`external-scheduler/` contains `README.md`, `src/index.mjs`,
`test/index.test.mjs`, and `wrangler.toml`. The documented Worker dispatches
existing GitHub workflows; its own test command is
`npm run test:external-scheduler`. The README explicitly separates probe mode,
disabled production cleanup, manual backup, and owner-approved production
scheduling.

### Package scripts

- Development/build: `predev`, `dev`, `prebuild`, `build`, `prestart`, `start`.
- Quality/tests: `lint`, `typecheck`, `test`, `test:watch`,
  `test:external-scheduler`, `test:coverage`, `test:api`, `test:lib`,
  `test:components`, `test:integration`, `test:auth-runtime`, `test:ci`,
  `test:e2e`, `test:e2e:disposable`, `test:e2e:ui`, `test:e2e:debug`, and
  `test:e2e:report`.
- Compose operations: `docker:up`, `docker:down`, `docker:logs`, `docker:ps`,
  and `cron:logs`.
- Neon operations: `db:migrate:neon`, `db:verify:neon`, `db:admin:neon`, and
  `db:cleanup:neon:once`.

`prebuild`, `predev`, and `prestart` copy the PDF worker asset. The operational
scripts include backup/restore, private storage, cleanup, secret generation,
database verification, and admin setup; they are not dead-code candidates
without workflow/operator-call-site review.

## Tests and validation wiring

There are 83 tracked Jest/Playwright-style `*.test.*`/`*.spec.*` files under
`tests/`, plus five support files: `tests/README.md`,
`tests/e2e/phase08-fixture.ts`, `tests/mocks/jose.ts`, `tests/setup.ts`, and
`tests/utils/test-utils.tsx`. The separate external scheduler has one Node test.

- API (20): `tests/api/api-utils-response.test.ts`,
  `assignments-profile-validation.test.ts`, `auth-confirmation.test.ts`,
  `authenticated-rate-limit.test.ts`, `auth-resend-confirmation.test.ts`,
  `auth-signin-route.test.ts`, `auth-signup-route.test.ts`,
  `baseline-node-response.test.ts`, `claims.test.ts`,
  `feedback-authorization.test.ts`, `internal-error-redaction.test.ts`,
  `lost-item-messages-access.test.ts`, `private-file-route.test.ts`,
  `private-read-data-minimization.test.ts`, `private-resource-delete.test.ts`,
  `private-upload-delete.test.ts`, `private-upload-failure.test.ts`,
  `profile-picture.test.ts`, `resource-ratings.test.ts`, and
  `signout-phase03.test.ts`.
- Components (5): `claim-form.test.tsx`,
  `delete-confirmation-dialog.test.tsx`, `profile-form.test.tsx`,
  `upcoming-deadlines.test.tsx`, and `use-form-draft.test.tsx`.
- E2E (12): `assignments.spec.ts`, `auth.spec.ts`,
  `auth-page-session-guard.spec.ts`, `dashboard.spec.ts`,
  `feedback-profile.spec.ts`, `form-draft-restoration.spec.ts`,
  `lost-found.spec.ts`, `private-files.spec.ts`, `resources.spec.ts`,
  `security.spec.ts`, `shared-toast.spec.ts`, and
  `signup-confirmation.spec.ts`.
- Integration (7): `auth-session-revocation.integration.test.ts`,
  `auth-token-lifecycle.integration.test.ts`, `data-flow.test.ts`,
  `phase03-database-roles.integration.test.ts`,
  `phase07-conversations-postgres.integration.test.ts`,
  `private-uploads-postgres.integration.test.ts`, and
  `revoked-session-route-matrix.test.ts`.
- Library (24): `auth-middleware.test.ts`, `authorization.test.ts`,
  `auth-session.test.ts`, `backup-service.test.ts`,
  `backup-service-s3.test.ts`, `csrf.test.ts`, `csrf-ssr.test.ts`,
  `database-client.test.ts`, `email-service-config.test.ts`,
  `email-transport.test.ts`, `file-validation.test.ts`,
  `generate-secrets.test.ts`, `jwt-secret.test.ts`, `logger-safe.test.ts`,
  `private-file-serving.test.ts`, `private-file-storage.test.ts`,
  `private-upload-migration.test.ts`, `rate-limit.test.ts`,
  `resource-uploader-label.test.ts`, `sanitize.test.ts`,
  `security-headers.test.ts`, `security-rate-limit.test.ts`,
  `validation.test.ts`, and `web-vitals.test.ts`.
- Scripts (9): `check-backup-freshness.test.ts`,
  `check-drive-retention.test.ts`, `cleanup-service.test.ts`,
  `database-connection.test.ts`, `diagnostic-startup.test.ts`,
  `package-encrypted-backup.test.ts`, `private-object-storage.test.ts`,
  `verify-backup-objects.test.ts`, and `verify-storage-target.test.ts`.
- Additional suites: `tests/middleware-api-auth.test.ts`,
  `tests/performance/performance.test.ts`,
  `tests/regression/regression.test.ts`, `tests/security/security.test.ts`,
  `tests/smoke/smoke.test.ts`, and `tests/uat/acceptance.test.ts`.

`jest.config.js` configures Jest through `next/jest`, maps `@/` aliases, loads
`tests/setup.ts`, and writes HTML/JUnit/coverage output under `test-reports/`.
`jest.jwt.config.cjs` is a separate auth-runtime configuration.
`playwright.config.ts` targets `tests/e2e/` with Chromium, Firefox, WebKit,
Mobile Chrome, and Mobile Safari projects; it can use an external base URL or
start the local dev server. The CI workflow runs install, audit, typecheck,
lint, Jest, auth-runtime tests, external scheduler tests, build, disposable
PostgreSQL integration suites, and Compose validation.

### Local validation for this inventory and cleanup batch

- `npm ci`: passed against the current lockfile (794 packages installed; the
  install audit reported zero vulnerabilities).
- `npm run typecheck`, `npm run lint`, and `npm run build`: passed.
- Focused disposable E2E selection for mobile navigation and the toast
  notification: 2 passed.
- A separate unfiltered disposable E2E attempt ran 60 Chromium tests and ended
  with 15 failures and 2 skipped. The failures include authentication/CSP and
  fixture-dependent journeys; the runner also discovers untracked worktree
  specs. This is not a clean full-suite result and is not attributed to this
  inventory change. No hosted CI or production behavior was verified.

## Configuration and deployment files

- Next/TypeScript/UI: `next.config.mjs`, `next-env.d.ts`, `proxy.ts`,
  `instrumentation.ts`, `tsconfig.json`, `postcss.config.mjs`,
  `eslint.config.mjs`, and `components.json`.
- Package/test configuration: `package.json`, `package-lock.json`,
  `jest.config.js`, `jest.jwt.config.cjs`, and `playwright.config.ts`.
- Container files: `Dockerfile`, `Dockerfile.neon-operations`,
  `compose.yaml`, `compose.neon-operations.yaml`,
  `.compose.integration.yaml`, `.compose.tls.integration.yaml`, and
  `.dockerignore`.
- Environment templates: `.env.example` and `.env.template`; neither is a
  production credential source.
- GitHub Actions: `.github/workflows/ci.yml`,
  `hosted-backup.yml`, `hosted-backup-freshness.yml`,
  `hosted-cleanup.yml`, `hosted-drive-retention-dry-run.yml`,
  `hosted-pg-dump-diagnostic.yml`, and `hosted-scheduler-probe.yml`.
- Other tracked root configs: `.gitattributes`, `.gitignore`, `AGENTS.md`,
  `docker.ps1`, `setup.bat`, `setup.sh`, and `validate-docker.ps1`.
- External scheduler config: `external-scheduler/wrangler.toml`.

## Cleanup candidate and decisions

The single inventory-selected low-risk removal batch is the already-applied
removal of the unused `@supabase/supabase-js` package from the manifest and
lockfile, revalidated here after a clean install. No further source removal is
justified by this inventory.

- **SDK evidence:** the package was a direct manifest dependency, but no
  tracked source, dynamic import, script, test, or build configuration imported
  it. Its lockfile entry had only an optional `@opentelemetry/api` peer; the
  lockfile update removed `@supabase/supabase-js`,
  `@supabase/auth-js`, `@supabase/functions-js`, `@supabase/phoenix`,
  `@supabase/postgrest-js`, `@supabase/realtime-js`, `@supabase/storage-js`,
  and `iceberg-js`. The active
  `lib/supabase/client.ts` import path delegates to `lib/auth/client.ts` and is
  used by the dashboard sidebar; it does not depend on the SDK.
- **Possible regression:** an untracked or external consumer could have
  imported the package directly. No such tracked application or tooling caller
  was found. The clean install, typecheck, E2E checks, and production build are
  the relevant verification boundaries; no production environment was tested.
- **Previously requested hook consolidation (separate from this batch):** the
  UI hook paths are now small re-exports of the canonical `hooks/`
  implementations. Existing UI import paths are retained; responsive
  navigation and the toast-related E2E flow cover user-visible behavior.

### Deliberately kept

- `lib/supabase/client.ts`: live adapter imported by the dashboard sidebar.
- `components/ui/use-mobile.tsx` and `components/ui/use-toast.ts`: compatibility
  re-exports that preserve generated-UI/legacy import paths.
- `hooks/use-mobile.ts` and `hooks/use-toast.ts`: canonical hook state and
  implementation.
- `components/ui/toaster.tsx` and `components/ui/toast.tsx`: legacy generated
  integration; the app root uses Sonner today, but removing the alternate
  component path could break consumers or generator conventions.
- `components/ui/sonner.tsx`: mounted by the root layout.
- `scripts/private-object-storage.js`: conditionally loads AWS S3 support for a
  supported storage configuration.
- `external-scheduler/`, backup/cleanup scripts, SQL migrations, and hosted
  workflows: operational behavior and historical schema changes require
  explicit caller/owner review, not name-based deletion.
- Tracked `test-reports/`, `test-results/`, `.tsupgrader/`, and
  `scripts/reports/` artifacts: CI, validation tooling, or prior verification
  references them; no cleanup was included.

The existing removal of the unused auth-server `createClient()` placeholder
predates this inventory batch and was not changed here. Authentication cleanup
was not expanded as part of this non-auth inventory task.
