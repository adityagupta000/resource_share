# Testing Framework

> Testing guide for CampusConnect

## Overview

CampusConnect uses **Jest** for unit and integration tests and **Playwright** for end-to-end tests.

### Test Categories

| Category            | Tests   | Priority |
| ------------------- | ------- | -------- |
| Unit Testing        | 120+    | High     |
| Integration Testing | 12      | High     |
| API Testing         | 17      | High     |
| E2E Testing         | 7 specs | High     |
| Performance Testing | 20      | Medium   |
| Security Testing    | 29      | Critical |
| Regression Testing  | 40+     | Medium   |
| UAT Testing         | 53      | High     |
| Smoke Testing       | 29      | Critical |
| Database Testing    | 29      | High     |

---

## Setup

### Prerequisites

- **Node.js 22+**
- Dependencies: `npm install`

### Testing Dependencies

```json
{
  "jest": "29.x",
  "@testing-library/react": "latest",
  "@testing-library/jest-dom": "latest",
  "@playwright/test": "latest",
  "ts-jest": "latest"
}
```

---

## Running Tests

```bash
# All unit/integration tests
npm test

# Watch mode
npm test -- --watch

# With coverage
npm test -- --coverage

# Single file
npm test -- tests/lib/auth.test.ts

# E2E tests (requires running app)
npx playwright test

# E2E with UI
npx playwright test --ui
```

---

## Test Structure

```text
tests/
├── api/               # API route tests
├── lib/               # Library unit tests (auth, CSRF, rate-limit, etc.)
├── components/        # React component tests
├── integration/       # Cross-layer integration tests
├── e2e/               # Playwright end-to-end specs
├── performance/       # Performance benchmarks
├── security/          # Security-specific tests (29 tests)
├── regression/        # Regression tests
├── uat/               # User acceptance tests
├── smoke/             # Smoke tests (quick sanity checks)
├── database/          # Database schema and trigger tests
└── setup.ts           # Jest global setup
```

---

## Key Test Areas

### Authentication Tests

- Argon2id hash/verify round-trip
- JWT sign and verify
- Session creation and revocation
- Rate limiting on signin/signup/reset endpoints
- Email confirmation flow
- Password reset token expiry

### Security Tests (29 tests)

- XSS attack vectors (10 tests)
- SQL injection prevention
- CSRF validation (missing header → 403, valid header → pass)
- IDOR prevention (other user's resource → 404)
- File upload security (malicious MIME types)
- Rate limit enforcement
- Authorization checks (student cannot access admin routes)

### Database Tests

- RLS policies (31 policies across 8 tables)
- Trigger behaviour (rating recalculation, expiry, message count)
- Constraint enforcement (UNIQUE ratings, duplicate claims)
- Index existence and GIN full-text search

---

## Jest Configuration

```js
// jest.config.js
module.exports = {
  testEnvironment: "node",
  transform: { "^.+\\.tsx?$": "ts-jest" },
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/$1" },
  coverageThreshold: {
    global: { branches: 70, functions: 70, lines: 70 },
  },
};
```

---

## Playwright Configuration

```ts
// playwright.config.ts
export default {
  testDir: "./tests/e2e",
  use: { baseURL: "http://localhost:3000" },
  projects: [{ name: "chromium" }, { name: "firefox" }, { name: "webkit" }],
};
```

---

## Related Documentation

- [Security Testing](SECURITY_TESTING.md) — security-specific test details
- [Load Testing](LOAD_TESTING_PERFORMANCE.md) — performance benchmarks
