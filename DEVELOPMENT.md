# Development Guide

Setup, workflow, and best practices for CampusConnect development.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Initial Setup](#initial-setup)
3. [Project Structure](#project-structure)
4. [Development Workflow](#development-workflow)
5. [Code Style & Standards](#code-style--standards)
6. [Common Commands](#common-commands)
7. [Debugging](#debugging)
8. [Performance Optimization](#performance-optimization)

---

## Prerequisites

### Required Software

- **Node.js:** 18+ or 20 LTS (LTS recommended)
- **npm:** 9+
- **Git:** 2.40+
- **Docker:** 20.10+ (optional, for containerized dev)
- **VS Code:** Recommended editor
- **Supabase Account:** For database and auth

### Recommended Extensions (VS Code)

- **ES7+ React/Redux/React-Native snippets** - dsznajder.es7-react-js-snippets
- **Tailwind CSS IntelliSense** - bradlc.vscode-tailwindcss
- **Thunder Client** - rangav.vscode-thunder-client (API testing)
- **Git Graph** - mhutchie.git-graph
- **Prettier** - esbenp.prettier-vscode
- **ESLint** - dbaeumer.vscode-eslint

---

## Initial Setup

### 1. Clone Repository

```bash
git clone https://github.com/adityagupta000/resource_share.git
cd resource_share
git checkout feature/comprehensive-test-suite
```

### 2. Install Dependencies

```bash
npm install
```

This installs:

- Next.js 16, React 19, TypeScript
- Supabase client
- Testing libraries (Jest, Playwright)
- UI components (shadcn/ui)
- Development tools

### 3. Setup Environment Variables

```bash
cp .env.example .env.local
```

Edit `.env.local` with your values:

```env
# Supabase Configuration
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL=http://localhost:3000

# Optional (for admin operations)
# SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

**Get values from:**

1. Go to Supabase Dashboard
2. Select your project
3. Settings → API → Copy ANON KEY and URL

### 4. Setup Database

Run SQL scripts in order:

```sql
-- From scripts/ directory
1. 001_create_profiles.sql
2. 002_create_resources.sql
3. 003_create_assignments.sql
4. 006_create_feedback.sql
5. 007_create_lost_and_found_tables.sql
6. 008_add_performance_indexes.sql
```

In Supabase:

1. Go to SQL Editor
2. Create new query
3. Paste script content
4. Run

### 5. Start Development Server

```bash
npm run dev
```

Visit: http://localhost:3000

---

## Project Structure

```
campusconnect/
├── app/                      # Next.js app router
│   ├── (dashboard)/         # Protected routes
│   │   ├── dashboard/       # Main dashboard
│   │   ├── resources/       # Browse/upload resources
│   │   ├── assignments/     # Task tracker
│   │   ├── lost-and-found/  # Lost items
│   │   ├── feedback/        # Bug reports
│   │   ├── admin/           # Admin panel
│   │   └── profile/         # User profile
│   ├── api/                 # API routes (handlers)
│   │   ├── resources/       # CRUD endpoints
│   │   ├── assignments/     # Assignment endpoints
│   │   ├── lost-items/      # Lost & found endpoints
│   │   ├── feedback/        # Feedback endpoints
│   │   ├── claims/          # Claim endpoints
│   │   ├── auth/            # Auth endpoints
│   │   ├── upload/          # File upload
│   │   └── health/          # Health check
│   ├── auth/                # Auth pages
│   │   ├── login/
│   │   ├── signup/
│   │   └── reset-password/
│   ├── layout.tsx           # Root layout
│   └── page.tsx             # Home page
│
├── components/              # React components
│   ├── ui/                 # shadcn/ui primitives
│   ├── dashboard/          # Dashboard components
│   ├── resources/          # Resource components
│   ├── assignments/        # Assignment components
│   ├── lost-and-found/     # Lost & found components
│   ├── feedback/           # Feedback components
│   └── admin/              # Admin components
│
├── lib/                     # Utility functions
│   ├── supabase/           # Database clients
│   │   ├── client.ts       # Browser client
│   │   └── server.ts       # Server client
│   ├── cache.ts            # Caching utilities
│   ├── authorization.ts    # RBAC helpers
│   ├── api-utils.ts        # API middleware
│   ├── validation.ts       # Input validation
│   ├── sanitize.ts         # XSS prevention
│   ├── rate-limit.ts       # Rate limiting
│   └── types.ts            # TypeScript types
│
├── hooks/                   # Custom React hooks
│   ├── use-mobile.ts
│   ├── use-pagination.ts
│   └── use-toast.ts
│
├── tests/                   # Test files
│   ├── api/                # API tests
│   ├── lib/                # Library tests
│   ├── components/         # Component tests
│   ├── integration/        # Integration tests
│   ├── e2e/                # E2E tests
│   └── setup.ts            # Test configuration
│
├── public/                  # Static assets
├── styles/                  # Global styles
├── scripts/                 # SQL setup scripts
│
├── package.json            # Dependencies
├── tsconfig.json           # TypeScript config
├── next.config.mjs         # Next.js config
├── jest.config.js          # Jest config
├── playwright.config.ts    # Playwright config
└── .env.example            # Environment template
```

---

## Development Workflow

### 1. Create Feature Branch

```bash
git checkout -b feature/feature-name
# or
git checkout -b fix/bug-name
```

### 2. Make Changes

**Example: Add new API endpoint**

Create `app/api/example/route.ts`:

```typescript
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  // Rate limit by IP
  const rateLimitResult = await withRateLimit(request, "example", 100);
  if (!rateLimitResult.success) return rateLimitResult.response!;

  // Authenticate
  return withAuth(async (userId, supabase) => {
    // Your logic here
    return Response.json({ success: true });
  });
}
```

### 3. Write Tests

Create `tests/api/example.test.ts`:

```typescript
import { GET } from "@/app/api/example/route";
import { NextRequest } from "next/server";

describe("GET /api/example", () => {
  it("should return success", async () => {
    const request = new NextRequest("http://localhost:3000/api/example");
    const response = await GET(request);
    expect(response.status).toBe(200);
  });
});
```

### 4. Run Tests

```bash
npm test tests/api/example.test.ts
npm run test:coverage
```

### 5. Lint & Format

```bash
npm run lint
```

### 6. Commit Changes

```bash
git add .
git commit -m "feat: add example endpoint"
```

### 7. Push & Create PR

```bash
git push origin feature/feature-name
```

Then create pull request on GitHub.

---

## Code Style & Standards

### TypeScript

- Strict mode enabled
- Explicit types for function parameters
- Avoid `any`, use `unknown` if needed
- Type definitions in `lib/types.ts`

**Example:**

```typescript
// Good
interface User {
  id: string;
  email: string;
  name: string;
}

function getUser(userId: string): Promise<User | null> {
  // ...
}

// Bad
function getUser(userId) {
  // No type
  // ...
  return user as any; // Using any
}
```

### React Components

- Use Server Components by default
- Add `"use client"` only when needed
- Use functional components
- Custom hooks for reusable logic

**Example:**

```typescript
// Good - Server Component
async function ResourceList() {
  const resources = await getResources();
  return <div>{/* ... */}</div>;
}

// Good - Client Component (only when needed)
"use client";
import { useState } from "react";

export function ResourceFilter() {
  const [category, setCategory] = useState("");
  return <div>{/* ... */}</div>;
}
```

### API Routes

- Always use rate limiting
- Always validate input with Zod
- Always check authorization
- Return proper HTTP status codes
- Handle errors gracefully

**Example:**

```typescript
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { validateUUID } from "@/lib/authorization";
import { resourceSchema } from "@/lib/validation";

export async function POST(request: NextRequest) {
  const rateLimitResult = await withRateLimit(request, "resource-create", 10);
  if (!rateLimitResult.success) return rateLimitResult.response!;

  return withAuth(async (userId, supabase) => {
    const body = await request.json();

    // Validate
    const result = resourceSchema.safeParse(body);
    if (!result.success) {
      return Response.json({ errors: result.error }, { status: 400 });
    }

    // Create
    const { data, error } = await supabase
      .from("resources")
      .insert([{ ...result.data, uploaded_by: userId }]);

    if (error) {
      return Response.json({ error: error.message }, { status: 500 });
    }

    return Response.json(data, { status: 201 });
  });
}
```

### File Naming

- Components: `PascalCase` (e.g., `ResourceCard.tsx`)
- Files/directories: `kebab-case` (e.g., `resource-card.tsx`)
- Utilities: `camelCase` (e.g., `getResources.ts`)
- Constants: `UPPER_SNAKE_CASE` (e.g., `CACHE_TAGS`)

---

## Common Commands

### Development

```bash
npm run dev          # Start dev server (port 3000)
npm run build        # Build for production
npm start            # Run production build
npm run lint         # Lint code with ESLint
```

### Testing

```bash
npm test              # Run unit tests (watch mode)
npm run test:watch   # Explicit watch mode
npm run test:coverage # Generate coverage report
npm run test:api     # Run API tests only
npm run test:e2e     # Run E2E tests
npm run test:ci      # CI mode (no watch)
```

### Database

```bash
# Run SQL scripts from Supabase dashboard
# See: scripts/001_create_profiles.sql, etc.
```

### Docker

```bash
.\docker.ps1 build   # Build production image
.\docker.ps1 dev     # Start development container
.\docker.ps1 start   # Start production container
```

---

## Debugging

### VS Code Debugging

**Launch configuration** (`.vscode/launch.json`):

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Next.js",
      "type": "node",
      "request": "launch",
      "program": "${workspaceFolder}/node_modules/.bin/next",
      "args": ["dev"],
      "console": "integratedTerminal",
      "env": {
        "NODE_ENV": "development"
      }
    }
  ]
}
```

Press `F5` to start debugging.

### Browser DevTools

- Open Chrome DevTools (`F12`)
- **Console:** View logs and errors
- **Network:** Inspect API requests
- **Application → Cookies:** Check auth tokens

### API Testing

Use Thunder Client or Postman:

```
POST http://localhost:3000/api/resources
Headers:
  Content-Type: application/json
  X-CSRF-Token: <token>

Body:
{
  "title": "Test",
  "category": "notes"
}
```

### Database Queries

Test in Supabase SQL Editor:

```sql
SELECT * FROM resources
WHERE uploaded_by = 'user-id'
ORDER BY created_at DESC
LIMIT 10;
```

### Logging

Add logs in code:

```typescript
console.log("Debug info:", data);
console.error("Error occurred:", error);
```

View in:

- Terminal (for server logs)
- Browser console (for client logs)

---

## Performance Optimization

### Caching Strategy

Use `lib/cache.ts` functions:

```typescript
import { getCachedResources, CACHE_TAGS } from "@/lib/cache";
import { revalidateTag } from "next/cache";

// Fetch with caching (60s)
const resources = await getCachedResources(supabase, filters);

// Invalidate after mutation
revalidateTag(CACHE_TAGS.RESOURCES);
revalidatePath("/resources");
```

### Database Query Optimization

- Use indexed columns in WHERE clauses
- Select only needed columns
- Use LIMIT for large result sets
- Use indexes for common filters

**Good:**

```typescript
const { data } = await supabase
  .from("resources")
  .select("id, title, category") // Only needed fields
  .eq("category", "notes") // Indexed column
  .eq("semester", 3) // Indexed column
  .limit(10);
```

**Bad:**

```typescript
const { data } = await supabase
  .from("resources")
  .select("*") // All fields
  .filter("description", "like", "%keyword%"); // No index
```

### Component Optimization

```typescript
// Use React.memo for expensive components
const ResourceCard = React.memo(function ResourceCard({ resource }) {
  return <div>{/* ... */}</div>;
});

// Use useMemo for expensive calculations
const sortedResources = useMemo(
  () => resources.sort((a, b) => b.rating - a.rating),
  [resources]
);

// Use useCallback to prevent unnecessary re-renders
const handleDownload = useCallback((resourceId: string) => {
  downloadResource(resourceId);
}, []);
```

### Image Optimization

```typescript
import Image from "next/image";

export function ResourceImage({ src, alt }: Props) {
  return (
    <Image
      src={src}
      alt={alt}
      width={300}
      height={200}
      placeholder="blur"
      blurDataURL="data:image/..."
      priority={false}  // Lazy load by default
    />
  );
}
```

---

## Related Documentation

- [README.md](README.md) - Quick start
- [PROJECT.md](PROJECT.md) - Platform documentation
- [TESTING.md](TESTING.md) - Testing guide
- [DOCKER.md](DOCKER.md) - Docker setup
- [API.md](API.md) - API reference

---

**Last Updated:** February 3, 2026  
**Version:** 1.0.0
