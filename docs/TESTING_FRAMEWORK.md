# Testing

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
