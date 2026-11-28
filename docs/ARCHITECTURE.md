# System Architecture

> Detailed system design, components, data flow, and directory structure

## Architecture Overview

CampusConnect is a full-stack monolith running in Docker Compose with clear separation between the frontend, application, and data layers.

```mermaid
flowchart TD
    subgraph Browser["Browser"]
        UI["React 19 · Next.js 16 · TypeScript<br/>Tailwind CSS v4 · shadcn/ui · Zod"]
    end

    subgraph AppServer["Next.js Server — Node.js 22"]
        MW["Proxy<br/>JWT precheck · CSRF tokens · Security Headers"]
        API["25+ API Route Handlers"]
        SC["Server Components · SSR Data Fetching"]
        MW --> API & SC
    end

    subgraph PG["PostgreSQL 17 — self-hosted Docker"]
        DB["auth + public schemas<br/>User, application, and private-file data<br/>Indexes, row-level policies, and triggers"]
    end

    subgraph FileStorage["Private object storage"]
        FS["Local filesystem or private S3 · authenticated file routes"]
    end

    Browser -- "HTTP / HTTPS" --> AppServer
    AppServer -- "Parameterized SQL via pg driver" --> PG
    AppServer -- "Mounted private upload volume" --> FileStorage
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
    F --> G["Proxy verifies the JWT cookie"]
    G --> H["Protected handlers validate the live session\nand current profile role"]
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
    A["GET /api/resources"] --> B["Proxy: verify JWT cookie"]
    B --> C{"Live session and role check"}
    C --> D["Query PostgreSQL"]
    D --> E["Return current rows"]
```

### Write Operation

```mermaid
flowchart TD
    A["POST /api/resources"] --> B["Proxy: verify JWT cookie"]
    B --> C{"CSRF and live-session checks"}
    C -- "Denied" --> C1["Reject request"]
    C -- "Authorized" --> D{"Rate limiter"}
    D -- "Exceeded" --> D1["429 Too Many Requests"]
    D -- "OK" --> E{"Zod schema validation"}
    E -- "Invalid" --> E1["400 Bad Request"]
    E -- "Valid" --> F{"Ownership / role check\nlib/authorization.ts"}
    F -- "Unauthorized" --> F1["404 Not Found\nIDOR prevention"]
    F -- "Authorized" --> G["Parameterized INSERT\nPostgreSQL authorization"]
    G --> H["revalidateTag() invalidates cache"]
    H --> I["Return success"]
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
    E -- "Valid" --> F["Write file to private upload volume"]
    F --> G["Insert file_assets metadata"]
    G --> H["Return authenticated /api/files/{id} reference"]
```

---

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
│       ├── 07_security_tables.sql
│       ├── 08_private_file_assets.sql
│       └── 09_runtime_roles.sql
├── scripts/
│   ├── cron-service.js
│   ├── backup-service.js
│   ├── manual-backup.sh      # Paired backup entry point with writer pause/resume
│   ├── restore-backup.sh     # Checksum-verified restore into a new Compose project
│   ├── verify-db.sql
│   ├── benchmark-search.sql
│   ├── delete-all-data.sql
│   └── run-verification.ps1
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

## Security Architecture (Layers)

| Layer          | Mechanism                                                    |
| -------------- | ------------------------------------------------------------ |
| Network        | HTTPS, CORS, CSP headers                                     |
| Application    | Rate limiting, CSRF double-submit cookie                     |
| Authentication | Argon2id hashing, JWT + server-side sessions                 |
| Authorization  | RLS policies, `verifyOwnership()` (IDOR prevention)          |
| Data           | Zod validation, HTML sanitization, parameterized SQL queries |

---

## Docker Compose Services

| Service | Image | Role |
| --- | --- | --- |
| `db` | `postgres:17-alpine` | PostgreSQL database |
| `app` | `campusconnect:latest` | Next.js web application |
| `cron` | `Dockerfile` `cron` target | Daily 02:00 UTC database and private-file cleanup |
| `backup` | `Dockerfile` `backup` target | On-demand paired database and private-upload backup |
| `admin-provisioner` | `campusconnect:latest` | One-shot first-administrator provisioning |
| `mailpit` | `axllent/mailpit` | Local SMTP sink |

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
