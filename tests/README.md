# CampusConnect Test Suite Documentation

## Overview

This is a comprehensive test suite for the CampusConnect Next.js 16 application with Supabase backend. The suite covers all major functionality including API routes, server-side utilities, components, integrations, database operations, and security.

## Test Structure

```
tests/
├── api/                          # API Route Tests
│   ├── auth.test.ts             # Authentication endpoints
│   ├── resources.test.ts         # Resource CRUD operations
│   ├── assignments.test.ts       # Assignment management
│   ├── feedback.test.ts          # Feedback submission
│   └── lost-items.test.ts        # Lost & found system
├── lib/                          # Library/Utility Function Tests
│   ├── authorization.test.ts     # Authorization checks
│   ├── sanitize.test.ts          # Input sanitization
│   ├── file-validation.test.ts   # File validation
│   ├── rate-limit.test.ts        # Rate limiting
│   └── validation.test.ts        # Input validation
├── components/                   # Component Tests
│   ├── resource-card.test.tsx    # Resource display
│   ├── assignment-form.test.tsx  # Assignment creation
│   └── feedback-form.test.tsx    # Feedback submission
├── integration/                  # Integration Tests
│   ├── auth-flow.test.ts         # Complete auth flow
│   ├── resource-flow.test.ts     # Resource lifecycle
│   ├── lost-found-flow.test.ts   # Lost item workflow
│   └── assignments-flow.test.ts  # Assignment management
├── database/                     # Database Tests
│   └── rls-policies.test.ts      # Row Level Security
├── security/                     # Security Tests
│   └── security.test.ts          # IDOR, XSS, CSRF, etc.
├── utils/                        # Test Utilities
│   └── test-utils.ts             # Mocks and helpers
└── setup.ts                      # Jest configuration
```

## Running Tests

### Run All Tests

```powershell
npm test
```

### Run Tests in Watch Mode

```powershell
npm run test:watch
```

### Run Tests with Coverage Report

```powershell
npm run test:coverage
```

### Run Specific Test Categories

```powershell
npm run test:api              # API routes only
npm run test:lib              # Library functions only
npm run test:components       # Components only
npm run test:integration      # Integration tests only
npm run test:all              # All tests with coverage
```

## Test Categories

### 1. API Route Tests (`tests/api/`)

#### auth.test.ts

- **Signup**: Email validation, password strength, duplicate prevention, rate limiting
- **Login**: Credential verification, token generation, session management
- **Password Reset**: Token generation, validation, new password hashing
- **Logout**: Session cleanup, cookie removal
- **Token Refresh**: Session extension, token validation

#### resources.test.ts

- **GET /api/resources**: Filtering, pagination, search
- **POST /api/resources**: Creation, validation, file URL handling
- **PUT /api/resources/[id]**: Updates, ownership verification
- **DELETE /api/resources/[id]**: Deletion, ownership check
- **POST /api/resources/[id]/download**: Download counting, analytics

#### assignments.test.ts

- **GET /api/assignments**: User assignments, filtering by status/priority
- **POST /api/assignments**: Creation, due date validation
- **PUT /api/assignments/[id]**: Status updates, ownership check
- **DELETE /api/assignments/[id]**: Deletion, authorization
- **POST /api/assignments/[id]/reminder**: Reminder sending, deduplication

#### feedback.test.ts

- **GET /api/feedback**: Listing, filtering, sorting
- **POST /api/feedback**: Creation, type validation, rate limiting
- **PUT /api/feedback/[id]**: Updates, admin notes
- **DELETE /api/feedback/[id]**: Admin-only deletion
- **POST /api/feedback/[id]/status**: Status updates

#### lost-items.test.ts

- **GET /api/lost-items**: Listing, filtering, search
- **POST /api/lost-items**: Item posting, image handling
- **PUT /api/lost-items/[id]**: Status updates
- **DELETE /api/lost-items/[id]**: Deletion
- **POST /api/claims**: Claim submission, deduplication
- **PUT /api/claims/[id]**: Approval/rejection workflow
- **Messages**: Authorized messaging between parties

### 2. Library Function Tests (`tests/lib/`)

#### authorization.test.ts

- UUID validation
- Resource ownership verification
- Assignment ownership verification
- Lost item ownership verification
- Admin role verification
- Consistent error messages (IDOR prevention)

#### sanitize.test.ts

- Category enum validation
- Search query sanitization
- XSS prevention (script tag removal)
- SQL injection prevention
- LIKE pattern escaping

#### file-validation.test.ts

- Allowed file type checking
- File extension extraction
- File size validation (50MB for resources, 5MB for images)
- MIME type validation

#### rate-limit.test.ts

- Request counting per key
- Window expiration
- Multiple key tracking
- Rate limit cleanup
- Statistics retrieval

#### validation.test.ts

- Email format validation
- Password strength checking (length, uppercase, numbers, special chars)
- Resource input validation
- Assignment input validation
- Enum validation
- Future date validation for due dates

### 3. Component Tests (`tests/components/`)

#### resource-card.test.tsx

- Rendering resource information
- Display of download counts
- Download button interaction
- Verified badge display
- Accessibility (heading hierarchy, button roles)

#### assignment-form.test.tsx

- Form field rendering
- Form submission
- Required field validation
- Loading state handling
- Priority enum validation
- Future date requirement

#### feedback-form.test.tsx

- All form fields rendering
- Form submission
- Type and priority enum validation
- Submit button disabled state
- Required field validation
- Rate limiting (API-level)

### 4. Integration Tests (`tests/integration/`)

#### auth-flow.test.ts

- **Signup Flow**: Password hashing, auth record creation, profile creation via trigger
- **Login Flow**: Credential verification, session creation, JWT token generation
- **Password Reset**: Email sending, token generation, password rehashing
- **Session Management**: Token refresh, logout, cookie cleanup

#### resource-flow.test.ts

- **Upload Flow**: File validation, storage upload, URL retrieval, metadata storage
- **Discovery**: Filtering, searching, caching (60s)
- **Download**: Counter increment, analytics tracking
- **Management**: Updates, deletion, ownership verification
- **Verification**: Admin-only resource marking

#### lost-found-flow.test.ts

- **Item Posting**: Form submission, image upload, record creation
- **Claim Submission**: Claim creation, notification
- **Claim Approval**: Status updates, item status change
- **Messaging**: Message exchange between parties, authorization
- **Search & Filter**: Query execution, pagination
- **Status Management**: Update and deletion workflow

#### assignments-flow.test.ts

- **Creation**: Assignment creation with reminders
- **Status Updates**: Lifecycle management (pending → in-progress → completed)
- **Reminders**: Overdue reminders, deduplication, bulk sending
- **Filtering & Sorting**: By status, priority, due date
- **Statistics**: Dashboard calculations
- **Validation**: Status transitions, date validation

### 5. Database Tests (`tests/database/`)

#### rls-policies.test.ts

- **Profiles**: View all, update own, delete own
- **Resources**: View all, update/delete own
- **Assignments**: View own, modify own
- **Feedback**: View all, update own/admin
- **Lost Items**: View all, update own
- **Claims**: View all, insert own, approve as owner
- **Messages**: View authorized, insert own
- **Service Role**: Admin bypass, key protection

### 6. Security Tests (`tests/security/`)

#### security.test.ts

- **IDOR Prevention**: Consistent error messages, ownership checks
- **XSS Prevention**: Input sanitization, HTML escaping
- **SQL Injection**: Parameterized queries, LIKE escaping, enum validation
- **CSRF Protection**: Token generation, validation, rejection handling
- **Rate Limiting**: Auth limits (5/15min), API limits (100/min), upload limits (10/min)
- **Authentication**: Argon2id hashing, HTTP-only cookies, PKCE flow
- **Input Validation**: Email, password, UUID, file types, file sizes
- **Security Headers**: X-Frame-Options, X-Content-Type-Options, Referrer-Policy, CSP

## Test Data & Mocks

### Mock Users

- `mockUser`: Standard authenticated user
- `mockProfile`: User profile from database

### Mock Resources

- `mockResource`: Sample study material
- `mockAssignment`: Sample assignment
- `mockFeedback`: Sample feedback
- `mockLostItem`: Sample lost item

### Mock Supabase Client

- Complete mock of Supabase client
- Mocked auth, database, and storage methods
- Can be customized per test

## Coverage Goals

The test suite aims for **70% coverage** across:

- **Branches**: 70%
- **Functions**: 70%
- **Lines**: 70%
- **Statements**: 70%

Run coverage report:

```powershell
npm run test:coverage
```

## Best Practices

### Writing Tests

1. **Clear test names**: Describe what is being tested
2. **Arrange-Act-Assert**: Setup → Execute → Verify
3. **One assertion per test**: Keep tests focused
4. **Mock external dependencies**: Database, HTTP, file system
5. **Test both success and failure cases**
6. **Test edge cases and boundary conditions**

### Testing Components

1. **Query by role**: Use `getByRole` instead of class names
2. **Test user interactions**: Click, submit, type
3. **Test accessibility**: ARIA labels, heading hierarchy
4. **Avoid implementation details**: Don't test internal state

### Testing API Routes

1. **Mock Supabase client**: Don't hit real database
2. **Test validation**: Input checking
3. **Test authorization**: Ownership verification
4. **Test error handling**: Proper HTTP status codes
5. **Test caching**: Cache invalidation after mutations

## Debugging Tests

### Run Single Test File

```powershell
npm test -- tests/api/resources.test.ts
```

### Run Tests Matching Pattern

```powershell
npm test -- --testNamePattern="resource"
```

### Debug Mode

```powershell
node --inspect-brk node_modules/jest/bin/jest.js --runInBand
```

### Verbose Output

```powershell
npm test -- --verbose
```

## Continuous Integration

Tests should run on:

- Every PR to `main` branch
- Before deployment to production
- As part of build process

### GitHub Actions Example

```yaml
name: Tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: "18"
      - run: npm install
      - run: npm run test:all
```

## Future Improvements

1. **E2E Tests**: Add Cypress or Playwright for end-to-end testing
2. **Performance Tests**: Load testing with k6 or Artillery
3. **Visual Regression**: Chromatic for component visual testing
4. **Mutation Testing**: Stryker to verify test quality
5. **Contract Testing**: Pact for API contracts
6. **Load Testing**: Database performance under concurrent load

## Troubleshooting

### Tests Failing After Changes

1. Check if mocks need updating
2. Verify test data matches schema
3. Run with `--verbose` flag
4. Check console output for errors

### Slow Tests

1. Check for unnecessary async operations
2. Reduce number of iterations in loops
3. Use `.only` to isolate tests
4. Profile with Jest timers

### Mock-Related Issues

1. Ensure mocks are cleared between tests
2. Check mock implementation matches real API
3. Verify jest.mock() paths are correct
4. Clear mock calls with `jest.clearAllMocks()`

## References

- [Jest Documentation](https://jestjs.io/)
- [React Testing Library](https://testing-library.com/react)
- [Supabase Testing Guide](https://supabase.com/docs/guides/testing)
- [Testing Library Best Practices](https://kentcdodds.com/blog/common-mistakes-with-react-testing-library)
