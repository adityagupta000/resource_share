# System Architecture

> Detailed system design, components, data flow, and directory structure

## Architecture Overview

CampusConnect is a full-stack monolith running in Docker Compose with clear separation between the frontend, application, and data layers.

```mermaid
flowchart TD
    subgraph Browser["Browser"]
        UI["React 18 · Next.js 16 · TypeScript<br/>Tailwind CSS v4 · shadcn/ui · Zod"]
    end

    subgraph AppServer["Next.js Server — Node.js 22"]
        MW["Middleware<br/>JWT validation · CSRF · Rate Limiting · Security Headers"]
        API["25+ API Route Handlers"]
        SC["Server Components · SSR Data Fetching"]
        MW --> API & SC
    end

    subgraph PG["PostgreSQL 17 — self-hosted Docker"]
        DB["12 tables · 2 schemas: auth + public<br/>31 RLS policies · 55 indexes<br/>5 GIN full-text indexes · 14 triggers"]
    end

    subgraph FileStorage["Supabase Storage — file uploads only"]
        FS["Study materials · Avatars · Feedback attachments"]
    end

    Browser -- "HTTP / HTTPS" --> AppServer
    AppServer -- "Parameterized SQL via pg driver" --> PG
    AppServer -- "HTTPS via Supabase Storage SDK" --> FileStorage
```

---

## Authentication Architecture

Auth is fully self-hosted — no Supabase Auth.

```mermaid
flowchart TD
    A["Login request"] --> B["POST /api/auth/signin"]
    B --> C["Argon2id verify\nlib/auth/self-hosted.ts"]
    C --> D["Issue HS256 JWT\njose library"]
    D --> E["Write auth.sessions row\nserver-side revocation support"]
    E --> F["Set httpOnly cookie\ncampusconnect_session"]
    F --> G["Middleware reads cookie\non every subsequent request"]
    G --> H["getUserFromToken()\nvalidates JWT + checks sessions table"]
    H --> I["User context passed\nto route handlers"]
```

Supabase is used **only** for file storage (the `@supabase/supabase-js` Storage client). All auth, session management, and user data live in the self-hosted Postgres.

---

## Data Flow

### Read Operation

```mermaid
flowchart TD
    A["GET /api/resources"] --> B["Middleware: validate JWT cookie"]
    B --> C{"Cache check\nunstable_cache"}
    C -- "HIT" --> D["Return cached rows"]
    C -- "MISS" --> E["Query PostgreSQL\nRLS applied"]
    E --> F["Cache result with tag"]
    F --> G["Return to client"]
```

### Write Operation

```mermaid
flowchart TD
    A["POST /api/resources"] --> B["Middleware: validate CSRF token + JWT"]
    B --> C{"Rate limiter"}
    C -- "Exceeded" --> C1["429 Too Many Requests"]
    C -- "OK" --> D{"Zod schema validation"}
    D -- "Invalid" --> D1["400 Bad Request"]
    D -- "Valid" --> E{"Ownership / role check\nlib/authorization.ts"}
    E -- "Unauthorized" --> E1["404 Not Found\nIDOR prevention"]
    E -- "Authorized" --> F["Parameterized INSERT\nRLS enforced"]
    F --> G["revalidateTag() invalidates cache"]
    G --> H["Return success"]
```

### File Upload

```mermaid
flowchart TD
    A["POST /api/upload"] --> B["Validate CSRF token + JWT"]
    B --> C{"Rate limit"}
    C -- "Exceeded" --> C1["429 Too Many Requests"]
    C -- "OK" --> D{"Client-side\nfile type / size check"}
    D -- "Invalid" --> D1["Show error to user"]
    D -- "Valid" --> E{"Server-side\nMIME magic bytes check"}
    E -- "Invalid" --> E1["Reject file"]
    E -- "Valid" --> F["Upload to Supabase Storage bucket"]
    F --> G["Return storage URL to caller"]
    G --> H["Caller stores URL\nin resources table"]
```

---

## Directory Structure

```
campus/
├── app/
│   ├── (dashboard)/          # Protected routes — require auth
│   │   ├── layout.tsx
│   │   ├── dashboard/
│   │   ├── resources/        # Browse, upload, preview, download
│   │   ├── assignments/      # Personal tracker
│   │   ├── lost-and-found/   # Lost/found items, claims, messages
│   │   ├── feedback/
│   │   ├── admin/            # Admin-only, role-gated
│   │   └── profile/
│   ├── api/
│   │   ├── auth/             # signin, signup, signout, session, reset-password
│   │   ├── resources/        # CRUD + ratings + download
│   │   ├── assignments/
│   │   ├── lost-items/       # Items + messages
│   │   ├── claims/
│   │   ├── feedback/
│   │   ├── upload/
│   │   ├── health/
│   │   └── cron/             # Cleanup endpoint (cron-secret protected)
│   ├── auth/                 # Public auth pages (login, signup, reset)
│   ├── layout.tsx
│   └── page.tsx
├── components/
│   ├── ui/                   # shadcn/ui primitives (30+ components)
│   ├── dashboard/
│   ├── resources/
│   ├── assignments/
│   ├── lost-and-found/
│   ├── feedback/
│   ├── admin/
│   ├── profile/
│   └── navigation/
├── lib/
│   ├── auth/
│   │   ├── self-hosted.ts    # Argon2id hash/verify, JWT sign/verify, session CRUD
│   │   ├── middleware.ts     # Cookie helpers, getUserFromRequest
│   │   └── jwt-only.ts       # Edge-compatible JWT check
│   ├── security/
│   │   ├── csrf-tokens.ts
│   │   ├── csrf-middleware.ts
│   │   ├── rate-limit.ts
│   │   ├── audit-log.ts
│   │   ├── sanitize.ts
│   │   └── headers.ts
│   ├── supabase/
│   │   ├── client.ts         # Re-exports from self-hosted layer (browser)
│   │   └── server.ts         # Re-exports from self-hosted layer (server)
│   ├── database/
│   │   └── client.ts         # pg Pool, query helper
│   ├── env.ts                # Zod env validation (SUPABASE_URL + ANON_KEY only)
│   ├── authorization.ts      # verifyOwnership, IDOR prevention
│   ├── cache.ts
│   ├── validation.ts
│   ├── sanitize.ts
│   └── types.ts
├── database/
│   └── init/                 # 7 SQL init scripts (run once on fresh volume)
│       ├── 01_create_schemas.sql
│       ├── 02_create_auth_schema.sql   # auth.users, auth.sessions
│       ├── 03_initial_schema.sql       # public tables
│       ├── 04_lost_and_found.sql
│       ├── 05_seed_admin.sql
│       ├── 06_cron_jobs.sql
│       └── 07_security_tables.sql
├── scripts/
│   ├── cron-service.js
│   ├── backup-service.js
│   ├── verify-db.sql
│   ├── benchmark-search.sql
│   ├── delete-all-data.sql
│   └── run-verification.ps1
├── hooks/
├── tests/
├── public/
├── Dockerfile
├── docker-compose.yml
├── next.config.mjs
├── middleware.ts
└── .env
```

---

## Caching Architecture

**Level 1: Browser** — static assets (images, fonts, CSS, JS) with long-lived cache headers.

**Level 2: Next.js automatic** — SSG pages, ISR revalidation.

**Level 3: `unstable_cache` (server)** — database query results with tag-based invalidation.

Cache durations:

| Data            | TTL   | Reason             |
| --------------- | ----- | ------------------ |
| Profiles        | 3600s | Rarely changes     |
| Resources list  | 60s   | Frequently updated |
| Resource detail | 300s  | Medium frequency   |
| Assignments     | 60s   | Personal, frequent |
| Dashboard stats | 60s   | Aggregated         |
| Lost items      | 60s   | Time-sensitive     |

On any POST/PUT/DELETE: `revalidateTag(CACHE_TAGS.RESOURCES)` + `revalidatePath(...)` immediately invalidates stale data.

---

## Security Architecture (Layers)

| Layer          | Mechanism                                                    |
| -------------- | ------------------------------------------------------------ |
| Network        | HTTPS, CORS, CSP headers                                     |
| Application    | Rate limiting, CSRF double-submit cookie                     |
| Authentication | Argon2id hashing, JWT + server-side sessions                 |
| Authorization  | RLS policies, `verifyOwnership()` (IDOR prevention)          |
| Data           | Zod validation, HTML/SQL sanitization, parameterized queries |

---

## Docker Compose Services

| Service                | Image                                  | Role                        |
| ---------------------- | -------------------------------------- | --------------------------- |
| `campusconnect-db`     | `postgres:17-alpine`                   | PostgreSQL database         |
| `campusconnect-app`    | `node:22-alpine` (multi-stage)         | Next.js web application     |
| `campus_cron`          | `node:22-alpine`                       | Runs cleanup tasks via cron |
| `campusconnect-backup` | `node:22-alpine` + `postgresql-client` | Daily `pg_dump`             |

The `campusconnect-app` image uses a multi-stage Dockerfile:

1. **builder** — `node:22-alpine` + `python3 make g++` for Argon2 native compilation
2. **runner** — lean production image; Next.js standalone file tracer bundles the compiled `.node` binary

---

## Related Documentation

- [Technology Stack](TECHNOLOGY_STACK.md)
- [API Documentation](API_DOCUMENTATION.md)
- [Security](SECURITY.md)
- [Docker Guide](DOCKER_GUIDE.md)
