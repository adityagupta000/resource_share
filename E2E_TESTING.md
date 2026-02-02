# End-to-End (E2E) Testing Guide

## Overview

This project uses **Playwright** for comprehensive end-to-end testing. E2E tests simulate real user workflows across authentication, resource management, assignments, lost & found, and general navigation.

## Setup

### Installation

Playwright is already installed:
```powershell
npm install -D @playwright/test
```

### Configuration

Configuration file: `playwright.config.ts`

**Key Settings:**
- Base URL: `http://localhost:3000`
- Test directory: `tests/e2e`
- Browsers: Chromium, Firefox, WebKit
- Mobile devices: Pixel 5 (Android), iPhone 12 (iOS)
- Auto-start dev server on `npm run test:e2e`
- Artifacts: Screenshots and videos on failure

## Running E2E Tests

### Basic Test Run
```powershell
npm run test:e2e
```
Runs all E2E tests in headless mode across all configured browsers.

### UI Mode (Recommended for Development)
```powershell
npm run test:e2e:ui
```
Opens interactive browser UI showing tests with live execution, step-by-step debugging, and trace viewer.

### Debug Mode
```powershell
npm run test:e2e:debug
```
Launches Playwright Inspector with full debugging capabilities:
- Step through test execution
- Inspect elements
- Modify locators in real-time
- View network activity

### Generate Report
```powershell
npm run test:e2e:report
```
Runs tests and generates an interactive HTML report showing:
- Test results and timings
- Screenshots/videos of failures
- Test traces

## Test Structure

### Test Files

Located in `tests/e2e/`:

1. **auth.spec.ts** (6 tests)
   - User signup
   - User login
   - Invalid credentials handling
   - Password reset
   - Logout
   - Auth redirects

2. **resources.spec.ts** (8 tests)
   - View resources list
   - Search resources
   - Filter by category/semester
   - View details
   - Download resources
   - Rate resources
   - Upload resource
   - Pagination

3. **assignments.spec.ts** (10 tests)
   - View assignments list
   - Create assignment
   - Filter by status/priority
   - Update status
   - Mark as completed
   - View statistics
   - Upcoming deadlines
   - Delete assignment

4. **lost-found.spec.ts** (8 tests)
   - View lost items
   - Post lost item
   - Post found item
   - Search items
   - Filter by location
   - View item details
   - Claim items
   - Item messaging

5. **dashboard.spec.ts** (11 tests)
   - Dashboard access
   - Profile info display
   - Navigation between sections
   - Profile page access
   - Theme toggle
   - Sidebar navigation
   - Mobile menu
   - Responsive layouts
   - Search functionality

**Total: 43 E2E tests** covering critical user workflows

## Key Testing Patterns

### Login Before Tests
```typescript
test.beforeEach(async ({ page }) => {
  await page.goto('/auth/login');
  await page.fill('input[type="email"]', 'e2e-test@example.com');
  await page.fill('input[type="password"]', 'TestPass123!');
  await page.click('button[type="submit"]');
  await page.waitForURL('**/dashboard');
});
```

### Waiting for Elements
```typescript
// Wait for network idle
await page.waitForLoadState('networkidle');

// Wait for URL
await page.waitForURL('**/resources/*');

// Wait for element visibility
await expect(page.locator('[data-testid="resource"]')).toBeVisible({ timeout: 5000 });
```

### Locating Elements
```typescript
// By test ID (recommended)
page.locator('[data-testid="save-button"]')

// By text
page.locator('text=/Upload|Save/i')

// By role
page.locator('button:has-text("Submit")')

// By placeholder
page.locator('input[placeholder*="Search"]')
```

### Handling Conditional Elements
```typescript
if (await element.isVisible()) {
  await element.click();
}

if (await items.count() > 0) {
  await items.first().click();
}
```

### File Upload
```typescript
await page.locator('input[type="file"]').setInputFiles('./tests/fixtures/file.pdf');
```

### Download Handling
```typescript
const downloadPromise = page.waitForEvent('download');
await page.click('button:has-text("Download")');
const download = await downloadPromise;
```

## Adding New Test IDs

For better test reliability, add `data-testid` attributes to React components:

```typescript
// Component.tsx
<div data-testid="resource-item">
  {/* content */}
</div>

// test.spec.ts
page.locator('[data-testid="resource-item"]')
```

## CI/CD Integration

### GitHub Actions Example

Create `.github/workflows/e2e.yml`:

```yaml
name: E2E Tests

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main, develop]

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 60
    
    steps:
      - uses: actions/checkout@v4
      
      - uses: actions/setup-node@v4
        with:
          node-version: 18
          cache: 'npm'
      
      - run: npm ci --legacy-peer-deps
      
      - run: npm run build
      
      - run: npx playwright install
      
      - run: npm run test:e2e
      
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: playwright-report
          path: test-reports/e2e/
          retention-days: 30
```

## Test Data Requirements

### Pre-requisites for E2E Tests

1. **Test User Account**
   - Email: `e2e-test@example.com`
   - Password: `TestPass123!`
   - Should exist in Supabase before running tests

2. **Sample Files** (for upload tests)
   - `tests/fixtures/sample.pdf` - For resource uploads
   - `tests/fixtures/test-image.jpg` - For lost item images

### Creating Test User

Run in Supabase SQL Editor:
```sql
-- Create auth user
INSERT INTO auth.users (email, raw_app_meta_data, raw_user_meta_data, encrypted_password)
VALUES (
  'e2e-test@example.com',
  '{"provider":"email"}',
  '{"name":"E2E Test User","semester":4,"branch":"CSE"}',
  crypt('TestPass123!', gen_salt('bf'))
)
ON CONFLICT DO NOTHING;
```

## Reports

### Report Locations

- **HTML Report**: `test-reports/e2e/index.html`
  - Interactive test results
  - Screenshots/videos of failures
  - Traces for debugging

- **JSON Report**: `test-reports/e2e/results.json`
  - Programmatic test results
  - CI/CD integration

- **JUnit XML**: `test-reports/e2e/junit.xml`
  - CI/CD parseable format
  - GitHub Actions integration

## Troubleshooting

### Tests Timeout

```powershell
# Increase timeout
playwright test --timeout=60000

# Or in test:
test.setTimeout(60000);
```

### Element Not Found

1. Check if element is hidden/not in viewport
2. Verify selectors match current DOM
3. Add wait for element visibility
4. Use `--debug` mode to inspect live

### Flaky Tests

1. **Use data-testid** instead of class names
2. **Wait properly** - don't use `page.waitForTimeout()`
3. **Handle optionals** - check visibility before interacting
4. **Retry logic** - Playwright retries on CI by default

### Mobile Test Issues

Mobile tests use Pixel 5 (Android) and iPhone 12 (iOS) emulation. If tests fail on mobile:
1. Check responsive design
2. Verify touch-friendly elements
3. Use UI mode to debug mobile viewport

## Best Practices

1. **Atomic Tests**: Each test should be independent
2. **Clear Names**: Use descriptive test names
3. **Wait Properly**: Always wait for elements/navigation
4. **Handle Conditions**: Check if elements exist before interacting
5. **Use IDs**: Add data-testid for reliable selectors
6. **Test Critical Paths**: Focus on user workflows
7. **Keep Fast**: Aim for < 5 seconds per test
8. **No Hardcoded Waits**: Use `waitForLoadState()` instead

## Common Assertions

```typescript
// Navigation
await expect(page).toHaveURL('/dashboard');

// Visibility
await expect(page.locator('button')).toBeVisible();

// Text
await expect(page.locator('h1')).toContainText('Title');

// Count
await expect(page.locator('.item')).toHaveCount(5);

// Attributes
await expect(page.locator('input')).toHaveAttribute('disabled');

// Classes
await expect(page.locator('div')).toHaveClass('active');
```

## Performance Metrics

Each test run generates performance data:
- Test duration
- Navigation timing
- Resource loading times
- Rendering performance

View in HTML report or JSON results.

## Next Steps

1. Create test data fixtures in `tests/fixtures/`
2. Add more specific user journey tests
3. Integrate with CI/CD pipeline
4. Monitor E2E test performance
5. Expand coverage to admin panel tests
6. Add visual regression testing (Percy/Chromatic)

## Support & Documentation

- [Playwright Docs](https://playwright.dev/)
- [Playwright API Reference](https://playwright.dev/docs/api/class-playwright)
- [Best Practices](https://playwright.dev/docs/best-practices)
- [Debugging](https://playwright.dev/docs/debug)
