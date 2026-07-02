# System Architecture

> Detailed system design, components, data flow, and directory structure

## Architecture Overview

CampusConnect follows a modern, full-stack architecture with clear separation of concerns:

```

                     Client (Browser)
  React 19 + Next.js 16 + TypeScript + Tailwind CSS v4

                      HTTP/HTTPS

           Next.js Server (API Routes)
   Authentication Middleware
   Rate Limiting Middleware
   CSRF Protection
   API Route Handlers (25+ endpoints)
   Server Component Data Fetching

                      SQL Queries

              Supabase PostgreSQL
   10 Tables with Row Level Security
   Connection Pooling
   Automated Backups
   15+ Performance Indexes



           Supabase Storage & Auth
   File Storage (resources, avatars, feedback)
   JWT Authentication
   Session Management

```

---

## Components & Responsibilities

### Frontend Layer

**React Components** (`components/`)

- UI primitives from shadcn/ui
- Dashboard-specific components
- Resource management components
- Assignment components
- Lost & found components
- Feedback components
- Admin panel components

**Pages** (`app/`)

- Next.js App Router pages
- Server Components for data fetching
- Route groups for layout sharing
- Protected routes (authentication required)

**Responsibilities:**

- User interface rendering
- Form validation (client-side)
- Optimistic updates
- Loading states & skeletons
- Error boundaries

### Application Layer

**API Routes** (`app/api/`)

- RESTful endpoints
- Request validation
- Response formatting
- Error handling
- Rate limiting enforcement

**Middleware** (`middleware.ts`)

- Authentication verification
- CSRF token generation
- Security headers
- Admin route protection
- Token refresh

**Responsibilities:**

- Business logic execution
- Data transformation
- Authorization checks
- Cache invalidation
- Logging

### Data Layer

**Database (Supabase PostgreSQL)**

- Data persistence
- Row Level Security policies
- Triggers and functions
- Connection pooling

**Storage (Supabase Storage)**

- File upload/download
- Presigned URLs
- Access control

**Responsibilities:**

- Data integrity
- Access control (RLS)
- Query optimization
- Backup and recovery

---

## Data Flow

### Read Operation Flow

```
1. User Request (GET /api/resources)
   ↓
2. Middleware validates JWT token
   ↓
3. Server checks cache (unstable_cache)
    Cache HIT → Return cached data (fast path)
    Cache MISS → Continue to database
   ↓
4. Query database with RLS
   ↓
5. Cache result for future requests
   ↓
6. Return response to client
```

### Write Operation Flow

```
1. User Submission (POST /api/resources)
   ↓
2. Middleware validates CSRF token & JWT
   ↓
3. Rate limiter checks request count
    Rate limit exceeded → 429 Error
    Within limit → Continue
   ↓
4. Validate input with Zod schema
    Invalid → 400 Error with details
    Valid → Continue
   ↓
5. Verify ownership (authorization)
    Unauthorized → 404 Error (IDOR prevention)
    Authorized → Continue
   ↓
6. Execute database operation with RLS
   ↓
7. Invalidate related cache tags
   ↓
8. Return success response
```

### File Upload Flow

```
1. User selects file (max 50MB)
   ↓
2. Client validates file type/size
    Invalid → Show error
    Valid → Continue
   ↓
3. Upload to Supabase Storage (/api/upload)
   ↓
4. Server validates file (magic bytes check)
    Invalid → Delete file, return error
    Valid → Continue
   ↓
5. Get file URL from storage
   ↓
6. Create resource record in database
   ↓
7. Return file URL to client
```

---

## Directory Structure

```
campusconnect/
 app/                      # Next.js App Router
    (dashboard)/         # Protected routes with shared layout
       layout.tsx       # Dashboard layout (sidebar, nav)
       dashboard/       # Main dashboard page
       resources/       # Resource browsing/upload
          page.tsx     # List resources
          [id]/       # View resource
          upload/     # Upload resource
          preview/[id]/ # PDF preview
       assignments/     # Assignment tracker
          page.tsx     # List assignments
          create/     # Create assignment
       lost-and-found/  # Lost & found
          page.tsx     # List items
          [id]/       # View item
          post/       # Post item
       feedback/        # Bug reports & features
          page.tsx     # List feedback
          create/     # Submit feedback
       admin/           # Admin panel (role-protected)
          page.tsx     # Admin dashboard
       profile/         # User profile
           page.tsx     # Edit profile

    api/                 # API Route Handlers
       resources/       # Resource CRUD
          route.ts     # GET (list), POST (create) - CSRF protected
          [id]/       # Resource by ID
             route.ts # GET, PUT, DELETE - CSRF protected
             ratings/ # NEW: Rating system
                 route.ts # POST (create), PATCH (update) - CSRF protected
             download/
                 route.ts # POST (download) - CSRF protected
             preview/
                 route.ts # GET (preview)
       assignments/     # Assignment CRUD - All CSRF protected
          route.ts     # GET, POST
          [id]/
              route.ts # GET, PUT, DELETE
       lost-items/      # Lost items CRUD - All CSRF protected
          route.ts     # GET, POST
          [id]/       # GET, PUT, DELETE
          messages/   # Direct messaging - CSRF protected
              route.ts # GET, POST (2-message limit enforced)
       claims/          # Item claims - CSRF protected
          route.ts     # GET, POST
          [id]/       # PUT (status update)
       feedback/        # Feedback CRUD - CSRF protected
          route.ts
          [id]/
              route.ts
       auth/            # Authentication endpoints
          signin/      # POST - CSRF protected
              route.ts
          signup/      # POST - CSRF protected
              route.ts
          signout/     # POST - CSRF protected
              route.ts
          session/     # GET - Session check
              route.ts
          reset-password/ # Password reset flow
              route.ts    # POST - Request reset
              confirm/
                  route.ts # GET (redirect), POST (confirm)
       upload/          # File upload endpoint - CSRF protected
          route.ts
       health/          # Health check (Docker)
          route.ts
       cron/            # Automated tasks
           cleanup-expired-items/
               route.ts # POST - Cron secret protected
       analytics/       # Analytics
           vitals/
               route.ts # POST

    auth/                # Authentication Pages
       layout.tsx       # Auth layout
       login/
          page.tsx
       signup/
          page.tsx
       forgot-password/
          page.tsx
       reset-password/
          page.tsx
       callback/        # OAuth callback
          route.ts
       error/
           page.tsx

    layout.tsx           # Root layout (global providers)
    page.tsx             # Home/landing page
    error.tsx            # Error page
    globals.css          # Global styles

 components/              # React Components
    ui/                 # shadcn/ui Primitives
       button.tsx
       input.tsx
       card.tsx
       dialog.tsx
       select.tsx
       badge.tsx
       skeleton.tsx
       ... (30+ UI components)
    dashboard/          # Dashboard Components
       stats.tsx
       recent-activity.tsx
       quick-actions.tsx
       welcome-banner.tsx
    resources/          # Resource Components
       resource-card.tsx
       resource-filters.tsx
       resource-upload-form.tsx
       rating-display.tsx
       download-button.tsx
    assignments/        # Assignment Components
       assignment-card.tsx
       assignment-form.tsx
       status-badge.tsx
       priority-indicator.tsx
    lost-and-found/     # Lost & Found Components
       item-card.tsx
       claim-form.tsx      # Context-aware form (lost vs found)
       claims-list.tsx     # Claims display for owners
       item-messages.tsx   # Message interface with ScrollArea
       post-item-form.tsx
    feedback/           # Feedback Components
       feedback-card.tsx
       feedback-form.tsx
       admin-notes.tsx
    admin/              # Admin Components
       resource-verification.tsx
       user-management.tsx
       feedback-management.tsx
    profile/            # Profile Components
       profile-form.tsx
       avatar-upload.tsx
       activity-history.tsx
    navigation/         # Navigation Components
       navbar.tsx
       sidebar.tsx
       mobile-nav.tsx
    theme-toggle.tsx    # Theme switcher
    pagination.tsx      # Pagination component
    error-boundary.tsx  # Error boundary
    delete-confirmation-dialog.tsx

 lib/                     # Utility Libraries
    supabase/           # Database Clients
       client.ts       # Browser client (PKCE flow)
       server.ts       # Server client (cookie-based)
       middleware.ts   # Middleware client
       proxy.ts        # Proxy for API routes
    cache.ts            # Caching utilities
    api-utils.ts        # API middleware (withAuth, withRateLimit)
    authorization.ts    # RBAC helpers (verifyOwnership)
    validation.ts       # Zod schemas
    sanitize.ts         # XSS prevention
    file-validation.ts  # File upload validation
    rate-limit.ts       # Rate limiter
    csrf.ts             # CSRF token utilities (client)
    csrf.server.ts      # CSRF token utilities (server)
    logger.ts           # Logging utilities
    error-handler.ts    # Error handling
    error-reporting.ts  # Error reporting
    performance.ts      # Performance monitoring
    web-vitals.ts       # Core Web Vitals tracking
    pagination.ts       # Pagination helpers
    types.ts            # TypeScript types
    utils.ts            # General utilities

 hooks/                   # Custom React Hooks
    use-mobile.ts       # Mobile detection
    use-pagination.ts   # Pagination state
    use-toast.ts        # Toast notifications

 tests/                   # Test Files
    api/                # API tests
    lib/                # Library unit tests
    components/         # Component tests
    integration/        # Integration tests
    e2e/                # End-to-end tests (Playwright)
    performance/        # Performance tests
    security/           # Security tests
    regression/         # Regression tests
    uat/                # User acceptance tests
    smoke/              # Smoke tests
    database/           # Database tests
    setup.ts            # Test configuration
    README.md           # Testing documentation

 public/                  # Static Assets
    cam_logo.png        # Logo
    ...                 # Other public files

 scripts/                 # SQL Scripts
    001_create_profiles.sql
    002_create_resources.sql
    003_create_assignments.sql
    006_create_feedback.sql
    007_create_lost_and_found_tables.sql
    008_add_performance_indexes.sql

 styles/                  # Additional Styles
    globals.css         # Global CSS

 .env.example            # Environment template
 .gitignore              # Git ignore rules
 .dockerignore           # Docker ignore rules
 Dockerfile              # Production Docker image
 Dockerfile.dev          # Development Docker image
 docker-compose.yml      # Production compose
 docker-compose.dev.yml  # Development compose
 docker.ps1              # Docker helper script (Windows)
 package.json            # Dependencies
 tsconfig.json           # TypeScript configuration
 next.config.mjs         # Next.js configuration
 jest.config.js          # Jest configuration
 playwright.config.ts    # Playwright configuration
 postcss.config.mjs      # PostCSS configuration
 tailwind.config.ts      # Tailwind CSS configuration
 components.json         # shadcn/ui configuration
 README.md               # Main documentation
```

---

## Component Interaction

### Authentication Flow

```
1. User visits protected route
   ↓
2. middleware.ts intercepts request
   ↓
3. Check auth.getUser() for session
    No session → Redirect to /auth/login
    Has session → Continue
   ↓
4. Check if admin route (/admin/*)
    Yes → Verify admin role in profiles table
      Not admin → Redirect to /dashboard
      Is admin → Allow access
    No → Allow access
   ↓
5. Render page with user context
```

### Resource Creation Flow

```
1. User fills upload form (client)
   ↓
2. Client validates file type/size
   ↓
3. Upload file to /api/upload
    Validate CSRF token
    Authenticate user
    Rate limit check
    Upload to Supabase Storage
    Return file URL
   ↓
4. Submit resource metadata to /api/resources
    Validate CSRF token
    Authenticate user
    Validate input with Zod
    Insert to database (RLS enforced)
    Invalidate cache
    Return success
   ↓
5. Client shows success, redirects to resource list
```

### Rating & Review Flow

```
1. User rates resource (1-5 stars)
   ↓
2. POST /api/resources/:id/rate
    Validate CSRF token
    Authenticate user
    Check if already rated (UNIQUE constraint)
      Exists → Update rating
      Not exists → Insert rating
    Calculate new average rating
    Update resource average_rating
    Invalidate resource cache
    Return updated average
   ↓
3. Client updates UI with new rating
```

---

## Caching Architecture

### Cache Layers

** Level 1: Browser Cache**

- Static assets (images, fonts, CSS, JS)
- Service worker (optional PWA)

**Level 2: Next.js Automatic Cache**

- Static pages (SSG)
- Revalidated pages (ISR)

**Level 3: unstable_cache (Server)**

- Database query results
- Tagged for selective invalidation

### Cache Tags

```typescript
CACHE_TAGS = {
  RESOURCES: "resources",
  ASSIGNMENTS: "assignments",
  FEEDBACK: "feedback",
  PROFILES: "profiles",
  LOST_ITEMS: "lost_items",
  CLAIMS: "claims",
  RATINGS: "ratings",
  MESSAGES: "messages",
};
```

### Cache Durations

| Data Type       | Duration    | Reason                            |
| --------------- | ----------- | --------------------------------- |
| Profiles        | 3600s (1hr) | Rarely changes                    |
| Resources List  | 60s         | Frequently updated                |
| Resource Detail | 300s (5min) | Medium update frequency           |
| Assignments     | 60s         | Personal data, frequent updates   |
| Dashboard Stats | 60s         | Aggregated data, moderate changes |
| Lost Items      | 60s         | Time-sensitive                    |

### Cache Invalidation Strategy

**On mutation (POST/PUT/DELETE):**

```typescript
revalidateTag(CACHE_TAGS.RESOURCES);
revalidatePath("/resources");
```

**Automatic expiration:**

- After cache duration expires
- Next request fetches fresh data

---

## Security Architecture

### Defense in Depth

**Layer 1: Network** - HTTPS, CORS, CSP headers  
**Layer 2: Application** - Rate limiting, CSRF protection  
**Layer 3: Authentication** - JWT tokens, Argon2id hashing  
**Layer 4: Authorization** - RLS, ownership verification  
**Layer 5: Data** - Input validation, output sanitization  
**Layer 6: Storage** - Encrypted at rest, access control

### Row Level Security Policies

**Table: resources**

```sql
-- SELECT: Everyone can view
CREATE POLICY "Public read access"
  ON resources FOR SELECT
  USING (true);

-- INSERT: Authenticated users only
CREATE POLICY "Authenticated insert"
  ON resources FOR INSERT
  WITH CHECK (auth.uid() = uploaded_by);

-- UPDATE: Owner or admin only
CREATE POLICY "Owner or admin update"
  ON resources FOR UPDATE
  USING (
    auth.uid() = uploaded_by OR
    EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
      AND role IN ('admin', 'moderator')
    )
  );

-- DELETE: Owner or admin only
CREATE POLICY "Owner or admin delete"
  ON resources FOR DELETE
  USING (
    auth.uid() = uploaded_by OR
    EXISTS (
      SELECT 1 FROM profiles
      WHERE id = auth.uid()
      AND role = 'admin'
    )
  );
```

**Table: assignments**

```sql
-- All operations: User sees only own assignments
CREATE POLICY "User owns assignment"
  ON assignments
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
```

---

## Deployment Architecture

### Development

```
Developer Machine
   npm run dev (Next.js dev server)
   localhost:3000
   Connected to Supabase dev project
```

### Staging

```
Docker Container
   Node.js 20 Alpine
   Next.js standalone server
   Port 3000
   Connected to Supabase staging project
```

### Production

```
Load Balancer (NGINX/Cloudflare)
   HTTPS termination
   Rate limiting
   DDoS protection

       Docker Container 1 (Instance 1)
       Docker Container 2 (Instance 2)
       Docker Container 3 (Instance 3)
           Health checks enabled
           Resource limits enforced
           Graceful shutdowns
           Connected to Supabase production
```

---

## Related Documentation

- [Project Overview](PROJECT_OVERVIEW.md) - System capabilities and features
- [Technology Stack](TECHNOLOGY_STACK.md) - Technologies and tools
- [Docker Setup](DOCKER_SETUP.md) - Container deployment
- [API Documentation](API_DOCUMENTATION.md) - API reference
- [Security Features](SECURITY_FEATURES.md) - Security implementation

---

**Last Updated:** February 19, 2026  
**Version:** 2.0.0
