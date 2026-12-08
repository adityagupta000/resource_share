# System Architecture

- [Architecture Overview](#architecture-overview) · [Authentication Architecture](#authentication-architecture) · [Data Flow](#data-flow)
- [Database schema](#database-schema) · [Directory Structure](#directory-structure) · [Data Reads and Invalidation](#data-reads-and-invalidation)
- [Application and database boundaries](#application-and-database-boundaries) · [Security Architecture (Layers)](#security-architecture-layers) · [Docker Compose Services](#docker-compose-services)
- [Related Documentation](#related-documentation)

> Detailed system design, components, data flow, and directory structure

## Architecture Overview

CampusConnect is a full-stack monolith running in Docker Compose with clear separation between the frontend, application, and data layers.

```mermaid
flowchart TD
    UI["Browser · React, Tailwind CSS and shadcn/ui"] --> Proxy["Next.js proxy · JWT precheck and CSRF cookies"]
    Proxy --> API["API route handlers"]
    Proxy --> SSR["Server components"]
    API --> DB["PostgreSQL · auth and public schemas"]
    SSR --> DB
    API --> Files["Private storage · filesystem or S3-compatible backend"]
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
    F --> G["Proxy checks JWT signature and claims\n(no database lookup)"]
    G --> H["Protected handlers validate the live session\nand check role where needed"]
    H --> I["User context passed\nto route handlers"]
```

New uploads are stored on the configured private filesystem or S3-compatible
backend and referenced through authenticated `/api/files/{id}` routes. The
Supabase SDK remains only for
cleanup of legacy file URLs. Authentication, sessions, and application data
use the self-hosted PostgreSQL database.

---

## Data Flow

### Read Operation

```mermaid
flowchart TD
    A["GET /resources (server-rendered page)"] --> B["Proxy JWT signature/claims precheck"]
    B --> C["Dashboard layout: live-session and profile checks"]
    C --> D["Page: parameterized count and paginated SELECT"]
    D --> E["Render current page"]
```

### Write Operation

```mermaid
flowchart TD
    A["POST /api/resources"] --> B["Proxy JWT signature/claims precheck"]
    B --> C["Route CSRF wrapper"]
    C --> D["Handler: live-session check + account quota"]
    D --> E{"Zod schema validation"}
    E -- "Invalid" --> E1["400 Bad Request"]
    E -- "Valid" --> F["Transaction checks file owner and state"]
    F --> G["Parameterized INSERT"]
    G --> H["Call revalidateTag for domain tags"]
    H --> I["Return success"]
```

### File Upload

```mermaid
flowchart TD
    A["POST /api/upload"] --> B["Proxy JWT signature/claims precheck"]
    B --> C["Route CSRF wrapper"]
    C --> D["Handler: live-session check + account quota"]
    D --> E["Parse and validate file on server"]
    E --> F["Write file to private storage"]
    F --> G["Insert owner-scoped file_assets metadata"]
    G --> H["Return authenticated /api/files/{id} reference"]
```

---

## Database schema

The database uses `auth` and `public` schemas.

| Table                       | Purpose                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| `auth.users`                | Credentials and email confirmation tokens                                                      |
| `auth.sessions`             | Active sessions and revocation state                                                           |
| `public.profiles`           | User profiles and roles                                                                        |
| `public.resources`          | Study resource metadata                                                                        |
| `public.assignments`        | Personal assignment entries                                                                    |
| `public.lost_items`         | Lost-and-found posts                                                                           |
| `public.claims`             | Claims on lost items                                                                           |
| `public.item_messages`      | Lost-item conversation messages                                                                |
| `public.feedback`           | User feedback                                                                                  |
| `public.ratings`            | Resource ratings                                                                               |
| `public.security_audit_log` | Selected sign-in/signup outcomes and staff actions; 90-day purge helper exists but is disabled |
| `public.lost_items_archive` | Expired item archive                                                                           |
| `public.file_assets`        | Private-upload metadata and lifecycle state                                                    |
| `auth.account_access`       | Account suspension state used by admin actions                                                 |

## Directory Structure

```
campus-connect/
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
│   │   ├── middleware.ts     # Session cookie helpers and auth guards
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
│   ├── authorization.ts      # Route-specific ownership/role helpers and ID validation
│   ├── cache.ts
│   ├── validation.ts
│   ├── sanitize.ts
│   └── types.ts
├── database/
│   └── init/                 # 9 ordered SQL init scripts (run on fresh database bootstrap)
│       ├── 01_create_schemas.sql
│       ├── 02_create_auth_schema.sql   # auth.users, auth.sessions
│       ├── 03_initial_schema.sql       # public tables
│       ├── 04_lost_and_found.sql
│       ├── 05_seed_admin.sql
│       ├── 06_cron_jobs.sql
│       ├── 07_security_tables.sql
│       ├── 08_private_file_assets.sql
│       └── 09_runtime_roles.sql
├── scripts/
│   ├── cron-service.js
│   ├── backup-service.js
│   ├── manual-backup.sh      # Paired backup entry point with writer pause/resume
│   ├── restore-backup.sh     # Checksum-verified restore into a new Compose project
│   ├── verify-hosted-role.sql
│   ├── verify-required-postgres-suites.js
│   ├── delete-all-data.sql
│   └── run-e2e-disposable.ps1
├── hooks/
├── tests/
├── public/
├── Dockerfile
├── compose.yaml
├── next.config.mjs
├── proxy.ts
└── .env
```

---

## Data Reads and Invalidation

Application data reads query PostgreSQL directly; no database read currently
uses `unstable_cache`. Mutations call `revalidateTag` for the relevant domain
tags, but those tags do not currently back cached query results.

---

## Application and database boundaries

- Server-side session checks support token revocation.
- Selected mutating routes use CSRF protection; public auth/link-token operations and Web Vitals have route-specific exceptions.
- Structured API inputs use route-level validation, with ordering relative to authentication and rate limits varying by handler.
- Database access uses parameterized PostgreSQL queries and runtime-role grants/RLS. In deployed configurations, student-level ownership is enforced in authenticated application queries; the web app uses a shared database login.
- Private uploads are served by authenticated routes with private cache headers.

## Security Architecture (Layers)

| Layer          | Mechanism                                                                                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network        | HTTPS, CORS, CSP headers                                                                                                                                       |
| Application    | Rate limiting, CSRF double-submit cookie                                                                                                                       |
| Authentication | Argon2id hashing, JWT + server-side sessions                                                                                                                   |
| Authorization  | Verified session user ID, route/query ownership checks, and role gates; deployed PostgreSQL grants/RLS constrain shared service roles, not individual students |
| Data           | Zod validation, HTML sanitization, parameterized SQL queries                                                                                                   |

---

## Docker Compose Services

| Service             | Image                        | Role                                                |
| ------------------- | ---------------------------- | --------------------------------------------------- |
| `db`                | `postgres:17-alpine`         | PostgreSQL database                                 |
| `app`               | `campusconnect:latest`       | Next.js web application                             |
| `cron`              | `Dockerfile` `cron` target   | Daily 02:00 UTC database and private-file cleanup   |
| `backup`            | `Dockerfile` `backup` target | On-demand paired database and private-upload backup |
| `admin-provisioner` | `campusconnect:latest`       | One-shot first-administrator provisioning           |
| `mailpit`           | `axllent/mailpit`            | Local SMTP sink                                     |

The `backup` service is in the `operations` profile and is not scheduled.
`scripts/manual-backup.sh` pauses the running `app` and `cron` services before
creating one paired set (database archive, private-upload archive, and
SHA-256 manifest) in the project-specific `backups` volume. It resumes the
services that were running on either success or failure. Operators must pause
any external writers and copy complete backup sets off-host; Compose does not
provide an off-host backup scheduler or copy job. Restore verifies both
archives and only proceeds when the target Compose project has no containers,
volumes, or network.

The admin-provisioner is also a one-shot operation. It receives database-owner
and admin credentials only for the explicit provisioning run; the web app does
not receive bootstrap admin credentials. App, database, and cron restart unless
stopped. The local Mailpit service is not a dependency of the app, so hosted
Compose runs can select `db`, `app`, and `cron` with external SMTP.

The `app` image uses a multi-stage Dockerfile:

1. **builder** — `node:22-alpine` + `python3 make g++` for Argon2 native compilation
2. **runner** — lean production image; Next.js standalone file tracer bundles the compiled `.node` binary

---

## Related Documentation

- [Technology Stack](TECHNOLOGY_STACK.md)
- [API Documentation](API_DOCUMENTATION.md)
- [Security](SECURITY.md)
- [Docker Guide](DOCKER_GUIDE.md)
