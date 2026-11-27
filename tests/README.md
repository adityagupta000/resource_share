# Test Suite

The project uses Jest for API, library, component, integration, security, and
regression tests. Playwright specs live in `tests/e2e/` and run separately.

## Install and run

```bash
npm ci
npm test
```

Useful focused commands:

```bash
npm run test:api
npm run test:lib
npm run test:components
npm run test:integration
npm run test:auth-runtime
npm run test:coverage
npm run test:e2e
```

`test:auth-runtime` uses the isolated Node.js Jest config for tests that need
real Web Crypto/JWT behavior. `test:e2e` starts the app through Playwright's
web-server config and requires a working local database, environment, and
installed browser binaries.

## CI checks

The GitHub Actions workflow runs the lockfile install, dependency audit,
TypeScript typecheck, ESLint, Jest, the isolated auth-runtime suite, and the
production build. E2E tests are kept separate because they require a configured
application and database.

See [docs/TESTING_FRAMEWORK.md](../docs/TESTING_FRAMEWORK.md) for the available
commands and test boundaries.
