# Testing Guide

Comprehensive guide to testing CampusConnect with Jest, Playwright, and Testing Library.

## Table of Contents

1. [Setup](#setup)
2. [Testing Framework](#testing-framework)
3. [Unit Tests](#unit-tests)
4. [Integration Tests](#integration-tests)
5. [Component Tests](#component-tests)
6. [E2E Tests](#e2e-tests)
7. [Best Practices](#best-practices)
8. [Running Tests](#running-tests)

---

## Setup

### Install Dependencies

```bash
npm install
```

Includes:

- `jest` - Testing framework
- `ts-jest` - TypeScript support
- `@testing-library/react` - Component testing
- `@testing-library/jest-dom` - DOM matchers
- `jest-environment-jsdom` - DOM environment
- `@playwright/test` - E2E testing
- `jest-mock-extended` - Enhanced mocking

### Configuration Files

**jest.config.js** - Jest configuration with:

- TypeScript support via ts-jest
- Next.js compatibility
- Path aliases (same as tsconfig.json)
- JSX/TSX support
- JSDOM environment for components
- Coverage thresholds (70%)

**playwright.config.ts** - Playwright configuration with:

- Chromium, Firefox, WebKit browsers
- Automatic server startup
- 30-second timeouts
- Screenshot on failure
- Video recording (optional)

**tests/setup.ts** - Test setup with:

- Mock Supabase client
- Mock environment variables
- Jest DOM matchers
- Global test utilities

### Environment Setup

Create `.env.local` (automatically mocked in tests):

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL=http://localhost:3000
```

Tests will use mocked versions to prevent API calls.

---

## Testing Framework

### Jest Configuration

```javascript
module.exports = {
  preset: "ts-jest",
  testEnvironment: "jsdom",
  roots: ["<rootDir>/tests"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/$1",
  },
  collectCoverageFrom: [
    "app/**/*.{ts,tsx}",
    "lib/**/*.{ts,tsx}",
    "components/**/*.{ts,tsx}",
    "!**/*.test.*",
  ],
  coverageThreshold: {
    global: {
      branches: 70,
      functions: 70,
      lines: 70,
      statements: 70,
    },
  },
};
```

### Test File Structure

All test files should:

1. Be in `tests/` directory
2. Mirror source structure
3. Use `.test.ts` or `.test.tsx` extension
4. Include describe blocks
5. Have clear test names

**Example structure:**

```
tests/
├── api/
│   ├── resources.test.ts
│   ├── assignments.test.ts
│   └── feedback.test.ts
├── lib/
│   ├── validation.test.ts
│   ├── authorization.test.ts
│   └── cache.test.ts
├── components/
│   ├── resources/
│   │   └── ResourceCard.test.tsx
│   └── dashboard/
│       └── Dashboard.test.tsx
├── integration/
│   └── auth-flow.test.ts
└── setup.ts
```

---

## Unit Tests

Testing individual functions and utilities.

### API Route Tests

```typescript
import { POST } from "@/app/api/resources/route";
import { NextRequest } from "next/server";

describe("POST /api/resources", () => {
  it("should create a resource", async () => {
    const request = new NextRequest("http://localhost:3000/api/resources", {
      method: "POST",
      body: JSON.stringify({
        title: "Test Notes",
        category: "notes",
        semester: 3,
        branch: "CSE",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(201);

    const data = await response.json();
    expect(data.id).toBeDefined();
  });

  it("should reject invalid category", async () => {
    const request = new NextRequest("http://localhost:3000/api/resources", {
      method: "POST",
      body: JSON.stringify({
        title: "Test",
        category: "invalid",
      }),
    });

    const response = await POST(request);
    expect(response.status).toBe(400);
  });
});
```

### Library Function Tests

```typescript
import { validateUUID } from "@/lib/authorization";
import { validateCategory } from "@/lib/sanitize";
import { getCacheKey } from "@/lib/cache";

describe("Authorization", () => {
  describe("validateUUID", () => {
    it("should validate correct UUID", () => {
      const uuid = "123e4567-e89b-12d3-a456-426614174000";
      expect(validateUUID(uuid)).toBe(true);
    });

    it("should reject invalid UUID", () => {
      expect(validateUUID("not-a-uuid")).toBe(false);
    });
  });
});

describe("Sanitization", () => {
  describe("validateCategory", () => {
    it("should accept valid categories", () => {
      expect(validateCategory("notes")).toBe(true);
      expect(validateCategory("pyq")).toBe(true);
      expect(validateCategory("assignment")).toBe(true);
      expect(validateCategory("books")).toBe(true);
    });

    it("should reject invalid categories", () => {
      expect(validateCategory("invalid")).toBe(false);
    });
  });
});
```

### Error Handling Tests

```typescript
import { AuthorizationError } from "@/lib/authorization";

describe("Error Handling", () => {
  it("should throw AuthorizationError on permission denied", async () => {
    const verifyOwnership = async () => {
      throw new AuthorizationError("Not authorized");
    };

    await expect(verifyOwnership()).rejects.toThrow(AuthorizationError);
  });
});
```

---

## Integration Tests

Testing interactions between multiple components.

### Database Integration

```typescript
import { createClient } from "@supabase/supabase-js";

describe("Database Integration", () => {
  let supabase: any;

  beforeAll(() => {
    // Use test database or mock
    supabase = {
      from: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockResolvedValue({ data: [] }),
    };
  });

  it("should fetch resources with filters", async () => {
    const result = await supabase
      .from("resources")
      .select("*")
      .eq("category", "notes");

    expect(result.data).toBeDefined();
  });
});
```

### Authentication Flow

```typescript
describe("Authentication Flow", () => {
  it("should signup and create profile", async () => {
    // 1. Sign up with Supabase Auth
    const { data, error } = await supabase.auth.signUp({
      email: "test@example.com",
      password: "SecurePassword123!",
    });

    expect(error).toBeNull();
    expect(data.user).toBeDefined();

    // 2. Verify profile was created
    const { data: profile } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", data.user.id)
      .single();

    expect(profile.email).toBe("test@example.com");
  });

  it("should login and get session", async () => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: "test@example.com",
      password: "SecurePassword123!",
    });

    expect(error).toBeNull();
    expect(data.session).toBeDefined();
    expect(data.session.access_token).toBeDefined();
  });
});
```

### API Integration

```typescript
describe("Resource API Integration", () => {
  it("should create, read, and update resource", async () => {
    // Create
    const createRes = await fetch("/api/resources", {
      method: "POST",
      body: JSON.stringify({
        title: "Test",
        category: "notes",
      }),
    });
    const created = await createRes.json();
    const resourceId = created.id;

    // Read
    const readRes = await fetch(`/api/resources/${resourceId}`);
    const resource = await readRes.json();
    expect(resource.title).toBe("Test");

    // Update
    const updateRes = await fetch(`/api/resources/${resourceId}`, {
      method: "PUT",
      body: JSON.stringify({ title: "Updated" }),
    });
    const updated = await updateRes.json();
    expect(updated.title).toBe("Updated");
  });
});
```

---

## Component Tests

Testing React components with Testing Library.

### Component Rendering

```typescript
import { render, screen } from '@testing-library/react';
import { ResourceCard } from '@/components/resources/ResourceCard';

describe('ResourceCard Component', () => {
  it('should render resource information', () => {
    const resource = {
      id: '1',
      title: 'Advanced React',
      category: 'notes',
      uploaded_by: 'user1',
      created_at: '2024-01-01'
    };

    render(<ResourceCard resource={resource} />);

    expect(screen.getByText('Advanced React')).toBeInTheDocument();
    expect(screen.getByText('notes')).toBeInTheDocument();
  });
});
```

### User Interactions

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { ResourceUploadForm } from '@/components/resources/ResourceUploadForm';

describe('ResourceUploadForm', () => {
  it('should submit form with data', async () => {
    const handleSubmit = jest.fn();
    render(<ResourceUploadForm onSubmit={handleSubmit} />);

    const input = screen.getByPlaceholderText('Title');
    const select = screen.getByDisplayValue('notes');
    const button = screen.getByText('Upload');

    fireEvent.change(input, { target: { value: 'Test' } });
    fireEvent.change(select, { target: { value: 'pyq' } });
    fireEvent.click(button);

    expect(handleSubmit).toHaveBeenCalled();
  });
});
```

### Form Validation

```typescript
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FeedbackForm } from '@/components/feedback/FeedbackForm';

describe('FeedbackForm Validation', () => {
  it('should show error for empty title', async () => {
    const user = userEvent.setup();
    render(<FeedbackForm />);

    const button = screen.getByText('Submit');
    await user.click(button);

    expect(screen.getByText('Title is required')).toBeInTheDocument();
  });

  it('should show error for invalid email', async () => {
    const user = userEvent.setup();
    render(<FeedbackForm />);

    const emailInput = screen.getByPlaceholderText('Email');
    await user.type(emailInput, 'invalid-email');

    const button = screen.getByText('Submit');
    await user.click(button);

    expect(screen.getByText('Invalid email')).toBeInTheDocument();
  });
});
```

---

## E2E Tests

End-to-end testing with Playwright.

### Authentication Flow

```typescript
import { test, expect } from "@playwright/test";

test.describe("Authentication", () => {
  test("should signup and login", async ({ page }) => {
    // Visit signup page
    await page.goto("http://localhost:3000/auth/signup");

    // Fill signup form
    await page.fill('input[name="name"]', "Test User");
    await page.fill('input[name="email"]', "test@example.com");
    await page.fill('input[name="password"]', "Password123!");

    // Submit
    await page.click('button[type="submit"]');

    // Verify redirect to dashboard
    await expect(page).toHaveURL("http://localhost:3000/dashboard");
  });

  test("should login with valid credentials", async ({ page }) => {
    await page.goto("http://localhost:3000/auth/login");

    await page.fill('input[name="email"]', "test@example.com");
    await page.fill('input[name="password"]', "Password123!");
    await page.click('button[type="submit"]');

    await expect(page).toHaveURL("http://localhost:3000/dashboard");
  });
});
```

### Resource Management

```typescript
test.describe("Resource Management", () => {
  test("should upload, view, and rate resource", async ({ page }) => {
    // Login first
    await page.goto("http://localhost:3000/auth/login");
    await page.fill('input[name="email"]', "test@example.com");
    await page.fill('input[name="password"]', "Password123!");
    await page.click('button[type="submit"]');

    // Navigate to resources
    await page.goto("http://localhost:3000/resources");

    // Click upload
    await page.click('button:has-text("Upload")');

    // Fill form
    await page.fill('input[name="title"]', "Test Notes");
    await page.selectOption('select[name="category"]', "notes");

    // Upload file
    await page.setInputFiles('input[type="file"]', "test.pdf");

    // Submit
    await page.click('button[type="submit"]');

    // Verify uploaded
    await expect(page.locator("text=Test Notes")).toBeVisible();
  });
});
```

### Lost & Found Workflow

```typescript
test.describe("Lost & Found", () => {
  test("should post lost item and receive claims", async ({ browser }) => {
    // User 1: Post lost item
    const page1 = await browser.newPage();
    await page1.goto("http://localhost:3000/lost-and-found");
    await page1.click('button:has-text("Post Item")');
    await page1.fill('input[name="name"]', "Gold Watch");
    await page1.click('button[type="submit"]');

    // User 2: View and claim
    const page2 = await browser.newPage();
    await page2.goto("http://localhost:3000/lost-and-found");
    await page2.click("text=Gold Watch");
    await page2.click('button:has-text("Claim Item")');
    await page2.fill('textarea[name="message"]', "I found it!");
    await page2.click('button[type="submit"]');

    // User 1: Check claims
    await page1.reload();
    await expect(page1.locator("text=1 claim")).toBeVisible();
  });
});
```

---

## Best Practices

### Writing Good Tests

✅ **Clear names:** Describe what the test does  
✅ **Single assertion:** Test one thing per test  
✅ **Arrange-Act-Assert:** Clear test structure  
✅ **DRY:** Use beforeEach/afterEach  
✅ **Isolation:** Tests don't depend on each other  
✅ **Mock external:** Mock APIs, databases  
✅ **Test behavior:** Not implementation details

### Test Coverage

✅ **Unit tests:** 70% coverage minimum  
✅ **Integration tests:** Critical paths  
✅ **E2E tests:** User workflows  
✅ **Error cases:** Also test failures  
✅ **Edge cases:** Boundary conditions

### Performance

✅ **Parallel execution:** Jest runs tests in parallel  
✅ **Caching:** Use test database snapshots  
✅ **Mocking:** Mock slow operations  
✅ **Timeouts:** Set reasonable limits

---

## Running Tests

### All Tests

```bash
npm test
```

Runs in watch mode (re-runs on changes).

### Specific Test Suite

```bash
npm test tests/api/resources.test.ts
npm test tests/lib/
npm test tests/components/
```

### Tests Matching Pattern

```bash
npm test -- --testNamePattern="authorization"
npm test -- --testNamePattern="upload"
```

### Coverage Report

```bash
npm run test:coverage
```

Generates report in `coverage/` directory.

### E2E Tests

```bash
npm run test:e2e        # Run all E2E
npm run test:e2e:ui     # With UI
npm run test:e2e:debug  # Debug mode
```

### CI Mode

```bash
npm run test:ci
```

Runs all tests with coverage, no watch.

---

## Related Documentation

- [README.md](README.md) - Quick start
- [PROJECT.md](PROJECT.md) - Platform documentation
- [DOCKER.md](DOCKER.md) - Docker setup
- [API.md](API.md) - API reference
- [DEVELOPMENT.md](DEVELOPMENT.md) - Development setup

---

**Last Updated:** February 3, 2026  
**Version:** 1.0.0
