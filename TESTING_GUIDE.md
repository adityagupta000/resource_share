# Test Configuration Guide

## Initial Setup

### 1. Install Dependencies

```powershell
npm install
```

This will install:

- `jest`: Testing framework
- `ts-jest`: TypeScript support for Jest
- `@testing-library/react`: React component testing
- `@testing-library/jest-dom`: DOM matchers
- `jest-environment-jsdom`: DOM environment for component tests
- `jest-mock-extended`: Enhanced mocking capabilities

### 2. Verify Jest Configuration

The `jest.config.js` file is already configured with:

- TypeScript support via `ts-jest`
- Next.js compatibility
- Path aliases matching your `tsconfig.json`
- JSX/TSX support
- JSDOM environment for component tests
- Coverage thresholds set to 70%

### 3. Environment Variables for Tests

Create or verify `.env.local` contains:

```
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=xxx
NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL=http://localhost:3000
```

These are mocked in `tests/setup.ts` to prevent real API calls.

## Test Execution Commands

### Full Test Suite

```powershell
npm test
```

Runs all tests in watch mode (re-runs on file changes).

### Coverage Report

```powershell
npm run test:coverage
```

Generates coverage report in `coverage/` directory.

### Run Specific Test Category

```powershell
npm run test:api              # Only API tests
npm run test:lib              # Only library function tests
npm run test:components       # Only component tests
npm run test:integration      # Only integration tests
npm run test:all              # All tests with detailed output and coverage
```

### Single Test File

```powershell
npm test tests/api/resources.test.ts
```

### Tests Matching Pattern

```powershell
npm test -- --testNamePattern="authorization"
```

### Watch Mode Specific File

```powershell
npm test -- --watch tests/lib/validation.test.ts
```

## Test File Organization

All test files should:

1. Be placed in `tests/` directory
2. Match the source file structure
3. Have `.test.ts` or `.test.tsx` extension
4. Include a describe block for the main feature
5. Include nested describe blocks for sub-features

## Writing New Tests

### Basic Test Structure

```typescript
describe("Feature Name", () => {
  beforeEach(() => {
    // Setup before each test
    jest.clearAllMocks();
  });

  afterEach(() => {
    // Cleanup after each test
  });

  it("should do something", () => {
    // Arrange
    const input = "test";

    // Act
    const result = functionUnderTest(input);

    // Assert
    expect(result).toBe("expected");
  });
});
```

### Testing Async Functions

```typescript
it("should handle async operations", async () => {
  const result = await asyncFunction();
  expect(result).toBeDefined();
});
```

### Testing with Mocks

```typescript
it("should call mock function", () => {
  const mockFn = jest.fn();
  functionThatCallsMock(mockFn);

  expect(mockFn).toHaveBeenCalled();
  expect(mockFn).toHaveBeenCalledWith("expected-arg");
});
```

## Mock Guidelines

### Pre-configured Mocks

The `tests/setup.ts` file includes:

- `next/navigation` mocked (useRouter, usePathname, useSearchParams)
- `next/cache` mocked (revalidateTag, revalidatePath)
- `@/lib/supabase/client` mocked (Supabase client)
- `@/lib/supabase/server` mocked (Server Supabase client)

### Creating Custom Mocks

For API routes:

```typescript
jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(() => mockSupabaseClient),
}));
```

For utilities:

```typescript
jest.mock("@/lib/authorization", () => ({
  verifyResourceOwnership: jest.fn(),
}));
```

### Using Mock Data

Import from `tests/utils/test-utils.ts`:

```typescript
import {
  mockUser,
  mockProfile,
  mockResource,
  mockAssignment,
  mockFeedback,
  mockLostItem,
  mockSupabaseClient,
} from "@/tests/utils/test-utils";
```

## Coverage Thresholds

The project enforces:

- **Branches**: 70% (code paths)
- **Functions**: 70% (function calls)
- **Lines**: 70% (code lines)
- **Statements**: 70% (code statements)

Files excluded from coverage:

- `tests/` directory
- `node_modules/`
- `.next/` directory
- `coverage/` directory

View coverage report:

```powershell
npm run test:coverage
open coverage/lcov-report/index.html  # View in browser
```

## Debugging Tests

### Isolate Single Test

```typescript
it.only("should debug this specific test", () => {
  // Only this test will run
});
```

### Skip Test

```typescript
it.skip("should skip this test", () => {
  // This test will be skipped
});
```

### Debug with Node Inspector

```powershell
node --inspect-brk node_modules/jest/bin/jest.js --runInBand tests/api/auth.test.ts
```

Then open `chrome://inspect` in Chrome DevTools.

### Verbose Output

```powershell
npm test -- --verbose
```

### Show Test Results Without Coverage

```powershell
npm test -- --no-coverage
```

## CI/CD Integration

### GitHub Actions Example

Create `.github/workflows/test.yml`:

```yaml
name: Tests
on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest

    strategy:
      matrix:
        node-version: [18.x, 20.x]

    steps:
      - uses: actions/checkout@v3

      - name: Use Node.js ${{ matrix.node-version }}
        uses: actions/setup-node@v3
        with:
          node-version: ${{ matrix.node-version }}
          cache: "npm"

      - name: Install dependencies
        run: npm ci

      - name: Run tests with coverage
        run: npm run test:all

      - name: Upload coverage to Codecov
        uses: codecov/codecov-action@v3
        with:
          files: ./coverage/coverage-final.json
```

## Performance Optimization

### Test Timeout (Default: 5000ms)

For slow tests:

```typescript
it("slow test", async () => {
  // test code
}, 10000); // 10 second timeout
```

### Parallel Execution

Tests run in parallel by default. To run sequentially:

```powershell
npm test -- --runInBand
```

### Focus on Slow Tests

```powershell
npm test -- --detectOpenHandles
```

## Troubleshooting

### Tests Pass Locally But Fail in CI

1. Check Node.js version matches
2. Verify environment variables are set
3. Run `npm ci` instead of `npm install`
4. Check for system-specific file paths

### Mock Not Working

1. Ensure `jest.mock()` is called before imports
2. Check mock path matches actual import path
3. Verify mock returns correct structure
4. Use `jest.clearAllMocks()` between tests

### TypeScript Errors in Tests

1. Ensure `@types/jest` is installed
2. Check `tsconfig.json` includes test files
3. Verify `ts-jest` configuration in jest.config.js

### Tests Timeout

1. Increase timeout for specific test
2. Check for unresolved promises
3. Verify mocks return values
4. Check for infinite loops

## Best Practices

### DO

✅ Write descriptive test names
✅ Test one thing per test
✅ Use beforeEach/afterEach for setup/cleanup
✅ Mock external dependencies
✅ Test both success and failure cases
✅ Group related tests in describe blocks
✅ Use meaningful assertions with messages

### DON'T

❌ Test implementation details
❌ Create dependencies between tests
❌ Use generic test names like "should work"
❌ Test multiple concerns in one test
❌ Leave console.log in tests
❌ Hardcode test data without explanation
❌ Skip error handling tests

## Useful Jest Commands

| Command                                                | Purpose                     |
| ------------------------------------------------------ | --------------------------- |
| `npm test`                                             | Run all tests in watch mode |
| `npm test -- --no-watch`                               | Run tests once              |
| `npm test -- --bail`                                   | Stop on first test failure  |
| `npm test -- --maxWorkers=1`                           | Run with single worker      |
| `npm test -- --updateSnapshot`                         | Update snapshots            |
| `npm test -- --coverage --coveragePathIgnorePatterns=` | Coverage without ignoring   |

## Further Resources

- [Jest Documentation](https://jestjs.io/docs/getting-started)
- [Testing Library Docs](https://testing-library.com/docs/react-testing-library/intro/)
- [Supabase Testing Guide](https://supabase.com/docs/guides/testing)
- [Next.js Testing](https://nextjs.org/docs/testing)
- [TypeScript Jest](https://kulshekhar.github.io/ts-jest/)
