# AGENTS.md

This file provides guidance to WARP (warp.dev) when working with code in this repository.

## Project Overview

CampusConnect is a Next.js 16 college resource management platform with Supabase backend. The application serves as a centralized hub for students to share study materials, track assignments, manage lost & found items, and submit feedback. Built to support 10,000+ concurrent users with sub-200ms response times through aggressive caching and database optimization.

**Tech Stack:**

- Next.js 16 (App Router) + React 19 + TypeScript
- Supabase (PostgreSQL with Row Level Security + Storage + Auth)
- Tailwind CSS v4 with shadcn/ui components
- Argon2id password hashing (client + server dual hashing)

## Common Commands

### Development

```powershell
# Start dev server
npm run dev

# Build production bundle
npm run build

# Start production server
npm start

# Lint code
npm run lint
```

### Docker Commands

```powershell
# Using PowerShell helper script (Windows) - RECOMMENDED
.\docker.ps1 build      # Build production image
.\docker.ps1 start      # Start container
.\docker.ps1 stop       # Stop container
.\docker.ps1 logs       # View logs
.\docker.ps1 dev        # Start dev environment
.\docker.ps1 status     # Check status
.\docker.ps1 health     # Check health
.\docker.ps1 help       # View all commands

# Using docker-compose directly
docker-compose up -d              # Start production
docker-compose down               # Stop production
docker-compose logs -f            # View logs
docker-compose -f docker-compose.dev.yml up   # Start dev

# Using Docker CLI
docker build -t campusconnect:latest .
docker run -p 3000:3000 --env-file .env.local campusconnect:latest
```

### Docker Health Check

- Health endpoint: `http://localhost:3000/api/health`
- Returns JSON with status, uptime, memory usage
- Used by Docker healthcheck every 30s
- Container marked healthy after 40s start period

### Database Setup

Run SQL scripts in this order from `scripts/` directory:

1. `001_create_profiles.sql` - User profiles and auth trigger
2. `002_create_resources.sql` - Study materials table
3. `003_create_assignments.sql` - Assignment tracker
4. `006_create_feedback.sql` - Feedback/bug reports
5. `007_create_lost_and_found_tables.sql` - Lost & found system (3 tables)
6. `008_add_performance_indexes.sql` - Performance optimization

**Note:** There are NO test files in this repository. Do not assume any testing framework is configured.

## Architecture Overview

### File Structure

```
app/
  (dashboard)/          # Protected routes with shared dashboard layout
    dashboard/          # Main dashboard
    resources/          # Browse/upload study materials
    assignments/        # Assignment tracker
    lost-and-found/     # Lost item management
    feedback/           # Bug reports & feature requests
    admin/              # Admin panel (role-protected)
    profile/            # User profile
  api/                  # API routes (Next.js Route Handlers)
    resources/          # CRUD for resources
    assignments/        # CRUD for assignments
    lost-items/         # Lost items + claims + messages
    feedback/           # Feedback management
    auth/               # Auth utilities
    upload/             # File upload to Supabase Storage
  auth/                 # Authentication pages (login, signup, reset)
components/
  ui/                   # shadcn/ui primitives
  dashboard/            # Dashboard-specific components
  resources/            # Resource-specific components
  assignments/          # Assignment components
  lost-and-found/       # Lost & found components
  feedback/             # Feedback components
  admin/                # Admin panel components
lib/
  supabase/
    client.ts           # Browser client (PKCE auth flow)
    server.ts           # Server client (with cookie handling)
  cache.ts              # Cached query functions using unstable_cache
  rate-limit.ts         # In-memory rate limiter (migrate to Redis for prod)
  authorization.ts      # RBAC helpers (prevent IDOR attacks)
  api-utils.ts          # withAuth, withRateLimit wrappers
  validation.ts         # Input validation utilities
  sanitize.ts           # Input sanitization (XSS prevention)
  file-validation.ts    # File upload validation
middleware.ts           # Auth + CSRF + security headers + admin route protection
```

### Route Groups

- `(dashboard)` group shares a common authenticated layout
- Routes in `(dashboard)` are protected by middleware (requires auth)
- Admin routes (`/admin/*`) require `role = 'admin'` or `'moderator'` in profiles table

### Database Architecture

**10 Tables** with Row Level Security (RLS) enabled on all:

**Core Tables:**

- `profiles` - User metadata (extends auth.users), auto-created via trigger
- `resources` - Study materials with file_url, category (notes/pyq/assignment/books), semester, branch
- `ratings` - Resource reviews (1-5 stars, UNIQUE constraint per user/resource)
- `assignments` - Personal task tracker with priority/status/due_date
- `feedback` - Bug reports and feature requests with admin_notes

**Lost & Found System:**

- `lost_items` - Lost/found item posts with images, location, status, reward_offered
- `claims` - Claims on lost items with approval workflow
- `item_messages` - Direct messaging between item poster and claimers

**RLS Policies:**

- Users can view all profiles (SELECT)
- Users can only modify their own data (UPDATE/DELETE WHERE user_id = auth.uid())
- Admins bypass RLS via service role key (not implemented in client code)
- Resources, assignments, feedback enforce strict ownership checks

**Indexes:** 15+ performance indexes including composite indexes for common filter combinations (category + created_at, semester + created_at, etc.). See `008_add_performance_indexes.sql` for complete list.

### Authentication Flow

**Sign Up:**

1. Client hashes password with Argon2id (lib/password-validation.ts)
2. Pre-hashed password sent to Supabase Auth (which applies additional bcrypt)
3. `on_auth_user_created` trigger auto-creates profile in profiles table
4. User metadata (name, roll_number, semester, branch) stored in profile

**Login:**

1. PKCE flow via `createClient()` from lib/supabase/client.ts
2. JWT tokens stored in HTTP-only cookies
3. Middleware refreshes tokens and checks auth status
4. CSRF tokens generated for authenticated users (dual cookie approach)

**Password Reset:**

- Email verification → Time-limited token → Re-hash with Argon2id → Supabase update

**Role-Based Access:**

- `role` field in profiles: 'student' (default), 'moderator', 'admin'
- Middleware checks admin role for `/admin/*` routes (redirects to /dashboard if unauthorized)
- Use `verifyAdminRole()` from lib/authorization.ts in API routes

### Caching Strategy

**All database reads should use cached functions from `lib/cache.ts`:**

- `getCachedResources(supabase, filters)` - 60s cache, tagged with CACHE_TAGS.RESOURCES
- `getCachedResourceById(supabase, id)` - 5min cache
- `getCachedUserAssignments(supabase, userId, filters)` - 60s cache
- `getCachedProfile(supabase, userId)` - 1hr cache
- `getCachedDashboardStats(supabase, userId)` - 60s cache
- `getCachedLostItems(supabase, filters)` - 60s cache
- `getCachedLostItemById(supabase, id)` - 5min cache

**Cache Invalidation:**
After mutations (POST/PUT/DELETE), call:

```typescript
revalidateTag(CACHE_TAGS.RESOURCES);
revalidatePath("/resources");
```

**IMPORTANT:** All cached functions require a `supabase` client instance passed as first parameter. Never call these without a client.

### API Route Patterns

**Standard API Route Template:**

```typescript
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

export async function POST(request: NextRequest) {
  // Rate limit by IP
  const rateLimitResult = await withRateLimit(request, "unique-key", 10);
  if (!rateLimitResult.success) return rateLimitResult.response!;

  // Authenticate and execute
  return withAuth(async (userId, supabase) => {
    const body = await request.json();

    // Validate inputs
    // Perform database operation
    // Revalidate cache

    return { success: true, data };
  });
}
```

**Rate Limits (defined in lib/rate-limit.ts):**

- General API: 100 req/min via `apiLimiter`
- Auth routes: 5 req/15min via `authLimiter`
- Resource uploads: 10 req/min (per IP)
- Custom limits: Use `withRateLimit(request, key, limit)`

**IMPORTANT:** For production deployment, migrate to Redis-based rate limiting using @upstash/ratelimit (instructions in lib/rate-limit.ts comments).

### Security Practices

**Input Validation:**

- Always validate UUIDs with `validateUUID(id)` from lib/authorization.ts
- Sanitize search queries with `sanitizeSearchQuery()` from lib/sanitize.ts
- Use `escapeLikePattern()` for SQL LIKE queries to prevent injection
- Validate categories with `validateCategory()` from lib/sanitize.ts

**Authorization Checks:**
Use helpers from `lib/authorization.ts`:

- `verifyResourceOwnership(supabase, userId, resourceId)` - Throws if user doesn't own resource
- `verifyAssignmentOwnership(supabase, userId, assignmentId)`
- `verifyLostItemOwnership(supabase, userId, itemId)`
- `verifyAdminRole(supabase, userId)` - Throws if not admin/moderator
- `verifyResourceOwnershipOrAdmin()` - Allows owner OR admin

These functions return consistent errors regardless of resource existence to prevent IDOR enumeration attacks.

**File Upload:**

- Validate file types with `isAllowedFileType()` from lib/file-validation.ts
- Max file size: 50MB for resources, 5MB for images
- Allowed types: PDF, DOC, DOCX, JPG, PNG, ZIP (see file-validation.ts for full whitelist)
- Files uploaded to Supabase Storage buckets: `resources`, `avatars`, `lost-items`, `feedback-screenshots`

**CSRF Protection:**

- Middleware generates dual CSRF tokens (httpOnly + readable) for authenticated users
- Client sends `X-CSRF-Token` header from `csrf_token_value` cookie
- Server validates against `csrf_token` httpOnly cookie
- Use `verifyCSRFToken()` from lib/csrf.server.ts in state-changing API routes

**Security Headers:**
Middleware sets industry-standard headers:

- X-Frame-Options: DENY
- X-Content-Type-Options: nosniff
- Referrer-Policy: strict-origin-when-cross-origin
- CSP (production only)

### Component Patterns

**UI Components:**

- Use shadcn/ui components from `components/ui/` (configured in components.json)
- Import path alias: `@/components/ui/button`
- Theme toggle available via next-themes (dark/light mode)
- Icons from `lucide-react`

**Path Aliases (tsconfig.json):**

- `@/*` → root directory
- `@/components/*` → components/
- `@/lib/*` → lib/
- `@/hooks/*` → hooks/
- `@/app/*` → app/

**Server vs Client Components:**

- Default to Server Components for data fetching
- Use `"use client"` only when needed (forms, interactivity, browser APIs)
- Fetch data in Server Components using `createClient()` from lib/supabase/server.ts
- For client-side fetching, use `createClient()` from lib/supabase/client.ts

### Environment Variables

Required in `.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=xxx
NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL=http://localhost:3000
```

**DO NOT commit `.env.local` to git** (already in .gitignore).

### Code Style & Conventions

**TypeScript:**

- Strict mode enabled in tsconfig.json
- Use explicit types for function parameters
- Avoid `any` type; use `unknown` if type truly unknown
- Type definitions in lib/types.ts

**Error Handling:**

- API routes should catch errors and return appropriate HTTP status codes
- Use `AuthorizationError` and `ResourceNotFoundError` from lib/authorization.ts
- Log errors with `logger` from lib/logger.ts (if available)

**Database Queries:**

- Always use parameterized queries (Supabase client handles this)
- Never concatenate user input into SQL strings
- Use RLS policies instead of manual WHERE user_id checks where possible
- Prefer cached functions from lib/cache.ts over direct Supabase queries

**Naming Conventions:**

- Components: PascalCase (e.g., `ResourceCard.tsx`)
- Files/directories: kebab-case (e.g., `lost-and-found/`)
- Functions: camelCase (e.g., `getCachedResources`)
- Constants: UPPER_SNAKE_CASE (e.g., `CACHE_TAGS`)
- Database columns: snake_case (e.g., `uploaded_by`, `created_at`)

### Common Pitfalls

1. **Forgetting to pass Supabase client to cached functions** - All functions in lib/cache.ts require a supabase instance
2. **Not invalidating cache after mutations** - Always call `revalidateTag()` after POST/PUT/DELETE
3. **Bypassing authorization checks** - Always use helpers from lib/authorization.ts, never trust client-provided user IDs
4. **Forgetting rate limiting on sensitive endpoints** - Wrap with `withRateLimit()` for user-generated content
5. **Using client components unnecessarily** - Prefer Server Components for better performance
6. **Not sanitizing search inputs** - Always use `sanitizeSearchQuery()` and `escapeLikePattern()`
7. **Hardcoding role checks** - Use `verifyAdminRole()` instead of manual role === 'admin' checks
8. **Ignoring TypeScript errors in build** - `next.config.mjs` has `ignoreBuildErrors: true` but this should be fixed, not relied upon

### Key Business Logic

**Resource Upload Flow:**

1. Client uploads file to Supabase Storage via `/api/upload` route
2. Client submits resource metadata with file_url to `/api/resources`
3. Server creates resource record with `uploaded_by = userId`
4. Cache invalidated via `revalidateTag(CACHE_TAGS.RESOURCES)`
5. Download counter incremented via `/api/resources/[id]/download`

**Assignment Status Workflow:**

- Pending → In-Progress → Completed
- `reminder_sent` flag prevents duplicate email reminders
- `due_date` triggers overdue warnings in UI

**Lost Item Claim Flow:**

1. User posts lost/found item to `lost_items` table
2. Other users submit claims to `claims` table with `claim_status = 'pending'`
3. Item owner reviews claims, updates `claim_status` to 'approved' or 'rejected'
4. Approved claims change item status to 'claimed'
5. Direct messaging via `item_messages` table between poster and claimer

**Reputation System:**

- `reputation_score` field in profiles table
- Currently not actively calculated (future feature)
- Intended to track resource quality contributions

**Resource Verification:**

- Admins can set `verified = true` on resources
- Verified resources displayed with badge/indicator in UI
- Only admins/moderators can modify verified status

### Deployment Notes

**Production Checklist:**

1. Migrate to Redis-based rate limiting (see lib/rate-limit.ts)
2. Enable CSP headers in middleware (currently production-only)
3. Set up Supabase database backups (weekly recommended)
4. Configure Vercel environment variables
5. Test RLS policies thoroughly (use service role key sparingly)
6. Enable Vercel Analytics for performance monitoring
7. Review and tighten `ignoreBuildErrors: true` in next.config.mjs

**Scaling Considerations:**

- Database uses connection pooling via Supabase (supports 10k+ concurrent)
- Next.js API routes are serverless functions (auto-scale)
- Consider CDN for static assets (Vercel provides this)
- Consider edge caching for frequently accessed resources
- Monitor cache hit rates and adjust CACHE_DURATION if needed

## Additional Context

**Documentation Files:**

- `CAMPUSCONNECT_FINAL_DOCUMENTATION.md` - Comprehensive platform documentation
- `FINAL_PROJECT_DOCUMENTATION.md` - Detailed project specifications
- `FINAL_DATABASE_SCHEMA.sql` - Complete SQL schema with comments

**Branches & Roles (in database):**
Valid values for `branch` field: CSE, ECE, EEE, ME, CE, IT, AI/ML, Data Science
Valid values for `role` field: student, admin, moderator
Valid semesters: 1-8
Valid resource categories: notes, pyq, assignment, books
Valid assignment priorities: low, medium, high
Valid assignment statuses: pending, in-progress, completed
Valid feedback types: bug, feature, report, other
Valid feedback priorities: low, medium, high, critical
Valid feedback statuses: open, in-progress, resolved, closed
Valid lost item statuses: lost, found, claimed

**Windows Specific:**
This project is in a Windows environment (PowerShell). Use PowerShell commands for shell operations, not bash/sh commands.
