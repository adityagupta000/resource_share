# System Architecture

[Execution boundaries](#component-and-execution-boundaries) · [Administrative pagination](#administrative-keyset-pagination) · [Complete schema catalog](#database-catalog-reference)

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
legacy Supabase-named adapters delegate to self-hosted authentication; the
Supabase SDK is not a runtime dependency. Authentication, sessions, and application data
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
│   │   ├── admin/            # Admin/moderator lists; maintenance is admin-only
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
│   ├── ui/                   # Reusable UI primitives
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
│   │   ├── rate-limit.ts
│   │   ├── audit-log.ts
│   │   ├── sanitize.ts
│   │   └── headers.ts
│   ├── supabase/
│   │   ├── client.ts         # Re-exports from self-hosted layer (browser)
│   │   └── server.ts         # Re-exports from self-hosted layer (server)
│   ├── database/
│   │   └── client.ts         # pg Pool, query helper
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
└── .env.template             # Tracked template; generated .env is local-only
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

## Component and execution boundaries

The App Router pages and layouts are Server Components unless they declare
`use client`. Dashboard pages authenticate, query PostgreSQL, and pass
role-filtered serializable data to application components. Forms, filter
controls, the PDF viewer, dialogs, theme controls and navigation use Client
Components for event handlers and browser state. Database credentials and
storage credentials stay server-side. `lib/auth/client.ts` calls cookie-based
HTTP endpoints; it is not a database client. `lib/supabase/client.ts` is a
compatibility import path to that client, not an external auth integration.

`proxy.ts` checks JWT signatures/claims on matched protected requests, creates
request IDs/CSP nonces, and provisions eligible CSRF cookies. Live session
revocation and role/ownership decisions happen later in
`lib/auth/middleware.ts`, `lib/auth/self-hosted.ts`, server pages and handlers.
A layout guard does not replace a handler guard. Preview sessions select
fictional fixtures through `lib/preview/`; preview mutation guards keep those
accounts read-only, with dedicated preview start/exit endpoints.

`lib/database/client.ts` uses a shared `pg` pool: local maximum 20 connections,
Neon pooled configuration maximum 10, idle timeout 30,000 ms, local connect
timeout 5,000 ms and pooled connect timeout 10,000 ms. These are configured
constants, not measured capacity. Administrator actions use a separate
two-connection function-only pool. `query` obtains/relinquishes a connection;
`transaction` issues BEGIN, invokes the callback on one client, then COMMIT or
ROLLBACK and releases the client. No application-wide SERIALIZABLE isolation
is configured: ordinary transactions inherit PostgreSQL's READ COMMITTED
default. A database failure is mapped/logged by the relevant caller; there is
no universal automatic retry for all web transactions.

Configuration flows from process environment into auth, database, storage and
mail helpers. Next.js native commands load supported local env files;
Compose interpolates its env file and ambient process variables before
constructing service environments. Ambient `APP_PORT` can therefore override
a disposable env-file value. Only explicitly public variables are suitable
for browser bundles; never place server secrets in `NEXT_PUBLIC_*` settings.
`instrumentation.ts`, `lib/logger.ts` and route telemetry expose safe operation,
request ID, duration and error-category data; they do not establish a complete
distributed tracing service. [Security](SECURITY.md) explains disclosure limits.

The single web application plus PostgreSQL is appropriate to the established
feature and operational requirements: joins, authorization and transactional
state stay close together. Cron and backup are operational targets from the
same repository, not separately designed business microservices. More web
replicas would require verified ingress trust and aggregate-quota requirements;
new search infrastructure needs representative query evidence. Additional
services are not justified by synthetic scale alone.

## Administrative keyset pagination

`lib/admin-pagination.ts` and `app/(dashboard)/admin/page.tsx` query only the
active listing. `components/admin/admin-list-pagination.tsx` renders GET
search at each original top input and previous/next links below the listing.
`admin-tabs.tsx` clears search/cursor on tab change.
Page sizes from `adminPageSize` are users/resources/lost-found/feedback 50,
audit-log 200, archive 100; fetching one extra row detects continuation. They
replace historical total-list caps. Each tab has one top text-search input
querying authorized records in the database.
The remaining dropdown filters operate on the current page.

All lists use timestamp DESC NULLS FIRST, UUID DESC. Archive uses `archived_at`;
the others use `created_at`. Forward from a null timestamp selects lower UUIDs
within the null partition plus every nonnull row. Forward from a nonnull
timestamp uses `(timestamp,id) < (cursor_timestamp,cursor_id)`, excluding nulls.
Previous from null selects greater UUIDs in the null partition only. Previous
from nonnull includes nulls or a greater tuple. Previous queries use timestamp
ASC NULLS LAST, UUID ASC, then reverse the fetched display page. Timestamp
text preserves PostgreSQL microseconds; a JavaScript Date roundtrip could
collapse distinct boundaries into milliseconds and omit/repeat rows.

The URL-safe base64 JSON cursor has exactly tab, direction, nullable timestamp
and identifier. `parseAdminCursor` checks exact keys, tab/role, directions,
calendar validity, UUID/account-reference format and a maximum encoded length
of 1,024 characters. Search trims and bounds input to 160 characters, escapes
literal wildcard characters and binds values. It searches the fields defined
by `adminSearchPredicate`: displayed names, tab-specific content/status fields
and permitted account references; admin-only email/roll/IP/message fields are
not included in moderator search.

Moderator Users cursors contain `acct-` plus 24 SHA-256 hex characters rather
than the profile UUID. `adminBoundaryQuery` resolves only the internal UUID
with a parameterized reference, matching nullable timestamp and current
authorized search, LIMIT 2. Zero or ambiguous matches restart at the first
page. The hash is a stable reference, not a secret, anonymity guarantee or
authorization credential. Other tabs use their permitted record UUIDs.
Malformed cursors reset; an exhausted/stale page offers first-page recovery.
Independent requests do not share a database snapshot: concurrent insertions
can appear after refresh and arbitrary edits can move rows across boundaries.
See [performance evidence](LOAD_TESTING_PERFORMANCE.md) for traversal,
precision, privacy and scan-cost measurements.

## Data relationships

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : creates
    AUTH_USERS ||--o{ SESSIONS : owns
    AUTH_USERS ||--o| ACCOUNT_ACCESS : suspension
    AUTH_USERS ||--o| STAFF_ACTION_CREDENTIALS : enrollment
    PROFILES o|--o{ RESOURCES : uploader
    AUTH_USERS ||--o{ ASSIGNMENTS : owns
    AUTH_USERS o|--o{ FILE_ASSETS : uploads
    RESOURCES ||--o{ RATINGS : receives
    AUTH_USERS ||--o{ RATINGS : writes
    RESOURCES ||--o{ RESOURCE_VIEW_SESSIONS : deduplicates
    SESSIONS ||--o{ RESOURCE_VIEW_SESSIONS : scopes
    AUTH_USERS ||--o{ LOST_ITEMS : posts
    LOST_ITEMS ||--o{ CLAIMS : receives
    AUTH_USERS ||--o{ CLAIMS : requests
    LOST_ITEMS ||--o{ ITEM_MESSAGES : contains
    AUTH_USERS ||--o{ FEEDBACK : submits
    AUTH_USERS o|--o{ SECURITY_AUDIT_LOG : actor
```

This conceptual diagram omits ancillary links for readability. The catalog
reference below records exact nullability, foreign keys, defaults and deletion
actions; a conceptual connector is not a substitute for those constraints.

## Database catalog reference

Verified on a fresh PostgreSQL 17.12 Compose initialization at source base `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`. This is a catalog snapshot of the tracked init scripts plus all sorted forward migrations; it does not assert present-day production parity. Types, nullable columns, defaults and constraints below are database-enforced. Route validation can be stricter. SQL extension implementation functions are not application APIs.

### auth.account_access

| Column            | PostgreSQL type | Nullable | Default |
| ----------------- | --------------- | -------- | ------- |
| user_id           | uuid | NO       | —       |
| suspended_at      | timestamp with time zone | YES      | —       |
| suspended_by      | uuid | YES      | —       |
| suspension_reason | text | YES      | —       |

Constraints (including exact referential actions):

- `account_access_pkey`: `PRIMARY KEY (user_id)`.
- `account_access_suspended_by_fkey`: `FOREIGN KEY (suspended_by) REFERENCES auth.users(id) ON DELETE SET NULL`.
- `account_access_suspension_state`: `CHECK ((((suspended_at IS NULL) AND (suspended_by IS NULL) AND (suspension_reason IS NULL)) OR ((suspended_at IS NOT NULL) AND (suspension_reason IS NOT NULL) AND ((length(btrim(suspension_reason)) >= 1) AND (length(btrim(suspension_reason)) <= 500)))))`.
- `account_access_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`.

### auth.sessions

| Column     | PostgreSQL type | Nullable | Default           |
| ---------- | --------------- | -------- | ----------------- |
| id         | uuid | NO       | gen_random_uuid() |
| user_id    | uuid | NO       | —                 |
| token      | text | NO       | —                 |
| expires_at | timestamp with time zone | NO       | —                 |
| created_at | timestamp with time zone | YES      | now()             |
| ip_address | inet | YES      | —                 |
| user_agent | text | YES      | —                 |

Constraints (including exact referential actions):

- `auth_sessions_token_sha256_hex`: `CHECK ((token ~ '^[0-9a-f]{64}$'::text))`.
- `expires_future`: `CHECK ((expires_at > created_at))`.
- `sessions_pkey`: `PRIMARY KEY (id)`.
- `sessions_token_key`: `UNIQUE (token)`.
- `sessions_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`.
- `token_length`: `CHECK ((length(token) >= 64))`.

### auth.staff_action_credentials

| Column        | PostgreSQL type | Nullable | Default |
| ------------- | --------------- | -------- | ------- |
| user_id       | uuid | NO       | —       |
| password_hash | text | NO       | —       |
| created_at    | timestamp with time zone | NO       | now()   |
| updated_at    | timestamp with time zone | NO       | now()   |

Constraints (including exact referential actions):

- `staff_action_credentials_pkey`: `PRIMARY KEY (user_id)`.
- `staff_action_credentials_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`.

### auth.users

| Column               | PostgreSQL type | Nullable | Default           |
| -------------------- | --------------- | -------- | ----------------- |
| id                   | uuid | NO       | gen_random_uuid() |
| email                | text | NO       | —                 |
| encrypted_password   | text | NO       | —                 |
| email_confirmed_at   | timestamp with time zone | YES      | —                 |
| confirmation_token   | text | YES      | —                 |
| confirmation_sent_at | timestamp with time zone | YES      | —                 |
| recovery_token       | text | YES      | —                 |
| recovery_sent_at     | timestamp with time zone | YES      | —                 |
| created_at           | timestamp with time zone | YES      | now()             |
| updated_at           | timestamp with time zone | YES      | now()             |
| last_sign_in_at      | timestamp with time zone | YES      | —                 |
| raw_user_meta_data   | jsonb | YES      | '{}'::jsonb       |

Constraints (including exact referential actions):

- `confirmation_token_length`: `CHECK (((confirmation_token IS NULL) OR (length(confirmation_token) >= 32)))`.
- `email_format`: `CHECK ((email ~* '^[A-Za-z0-9._%''+-]+@[A-Za-z0-9.-]+\.[A-Z\|a-z]{2,}$'::text))`.
- `recovery_token_length`: `CHECK (((recovery_token IS NULL) OR (length(recovery_token) >= 32)))`.
- `users_confirmation_token_key`: `UNIQUE (confirmation_token)`.
- `users_email_key`: `UNIQUE (email)`.
- `users_pkey`: `PRIMARY KEY (id)`.
- `users_recovery_token_key`: `UNIQUE (recovery_token)`.

### public.assignments

| Column        | PostgreSQL type | Nullable | Default           |
| ------------- | --------------- | -------- | ----------------- |
| id            | uuid | NO       | gen_random_uuid() |
| user_id       | uuid | NO       | —                 |
| title         | text | NO       | —                 |
| subject       | text | YES      | —                 |
| description   | text | YES      | —                 |
| due_date      | timestamp with time zone | NO       | —                 |
| priority      | text | YES      | 'medium'::text    |
| status        | text | YES      | 'pending'::text   |
| reminder_sent | boolean | YES      | false             |
| created_at    | timestamp with time zone | YES      | now()             |
| updated_at    | timestamp with time zone | YES      | now()             |
| completed_at  | timestamp with time zone | YES      | —                 |

Constraints (including exact referential actions):

- `assignments_pkey`: `PRIMARY KEY (id)`.
- `assignments_priority_check`: `CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text])))`.
- `assignments_status_check`: `CHECK ((status = ANY (ARRAY['pending'::text, 'in-progress'::text, 'completed'::text])))`.
- `assignments_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE`.

### public.campusconnect_migration_state

| Column | PostgreSQL type | Nullable | Default |
| ------ | --------------- | -------- | ------- |
| id     | boolean | NO       | true    |
| ready  | boolean | NO       | false   |

Constraints (including exact referential actions):

- `campusconnect_migration_state_id_check`: `CHECK ((id = true))`.
- `campusconnect_migration_state_pkey`: `PRIMARY KEY (id)`.

### public.campusconnect_schema_migrations

| Column         | PostgreSQL type | Nullable | Default |
| -------------- | --------------- | -------- | ------- |
| migration_name | text | NO       | —       |
| applied_at     | timestamp with time zone | NO       | now()   |

Constraints (including exact referential actions):

- `campusconnect_schema_migrations_pkey`: `PRIMARY KEY (migration_name)`.

### public.claims

| Column                 | PostgreSQL type | Nullable | Default                      |
| ---------------------- | --------------- | -------- | ---------------------------- |
| id                     | uuid | NO       | gen_random_uuid()            |
| item_id                | uuid | NO       | —                            |
| claimer_id             | uuid | NO       | —                            |
| claim_status           | character varying(50) | YES      | 'pending'::character varying |
| claim_description      | text | YES      | —                            |
| claimed_at             | timestamp with time zone | YES      | now()                        |
| resolved_at            | timestamp with time zone | YES      | —                            |
| conversation_opened_at | timestamp with time zone | YES      | —                            |

Constraints (including exact referential actions):

- `claims_claim_status_check`: `CHECK (((claim_status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'rejected'::character varying])::text[])))`.
- `claims_claimer_id_fkey`: `FOREIGN KEY (claimer_id) REFERENCES profiles(id) ON DELETE CASCADE`.
- `claims_item_id_claimer_id_key`: `UNIQUE (item_id, claimer_id)`.
- `claims_item_id_fkey`: `FOREIGN KEY (item_id) REFERENCES lost_items(id) ON DELETE CASCADE`.
- `claims_pkey`: `PRIMARY KEY (id)`.

### public.feedback

| Column         | PostgreSQL type | Nullable | Default           |
| -------------- | --------------- | -------- | ----------------- |
| id             | uuid | NO       | gen_random_uuid() |
| user_id        | uuid | NO       | —                 |
| type           | text | NO       | —                 |
| subject        | text | NO       | —                 |
| description    | text | NO       | —                 |
| priority       | text | YES      | 'medium'::text    |
| status         | text | YES      | 'open'::text      |
| resource_id    | uuid | YES      | —                 |
| screenshot_url | text | YES      | —                 |
| admin_notes    | text | YES      | —                 |
| created_at     | timestamp with time zone | YES      | now()             |
| updated_at     | timestamp with time zone | YES      | now()             |
| resolved_at    | timestamp with time zone | YES      | —                 |

Constraints (including exact referential actions):

- `feedback_pkey`: `PRIMARY KEY (id)`.
- `feedback_priority_check`: `CHECK ((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text])))`.
- `feedback_resource_id_fkey`: `FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE SET NULL`.
- `feedback_status_check`: `CHECK ((status = ANY (ARRAY['open'::text, 'in-progress'::text, 'resolved'::text, 'closed'::text])))`.
- `feedback_type_check`: `CHECK ((type = ANY (ARRAY['bug'::text, 'feature'::text, 'report'::text, 'other'::text])))`.
- `feedback_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE`.

### public.file_assets

| Column           | PostgreSQL type | Nullable | Default           |
| ---------------- | --------------- | -------- | ----------------- |
| id               | uuid | NO       | —                 |
| owner_id         | uuid | YES      | —                 |
| purpose          | text | NO       | —                 |
| storage_key      | text | NO       | —                 |
| legacy_reference | text | YES      | —                 |
| original_name    | text | NO       | —                 |
| content_type     | text | NO       | —                 |
| size_bytes       | bigint | NO       | —                 |
| sha256           | character(64) | NO       | —                 |
| status           | text | NO       | 'temporary'::text |
| resource_id      | uuid | YES      | —                 |
| lost_item_id     | uuid | YES      | —                 |
| created_at       | timestamp with time zone | NO       | now()             |
| expires_at       | timestamp with time zone | YES      | —                 |

Constraints (including exact referential actions):

- `file_assets_check`: `CHECK ((((purpose = 'resource'::text) AND (lost_item_id IS NULL)) OR ((purpose = 'lost_item'::text) AND (resource_id IS NULL)) OR ((purpose = 'profile'::text) AND (resource_id IS NULL) AND (lost_item_id IS NULL))))`.
- `file_assets_lost_item_id_fkey`: `FOREIGN KEY (lost_item_id) REFERENCES lost_items(id) ON DELETE SET NULL`.
- `file_assets_owner_id_fkey`: `FOREIGN KEY (owner_id) REFERENCES profiles(id) ON DELETE SET NULL`.
- `file_assets_pkey`: `PRIMARY KEY (id)`.
- `file_assets_purpose_check`: `CHECK ((purpose = ANY (ARRAY['resource'::text, 'lost_item'::text, 'profile'::text])))`.
- `file_assets_resource_id_fkey`: `FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE SET NULL`.
- `file_assets_size_bytes_check`: `CHECK ((size_bytes > 0))`.
- `file_assets_status_check`: `CHECK ((status = ANY (ARRAY['temporary'::text, 'active'::text, 'pending_deletion'::text])))`.
- `file_assets_storage_key_key`: `UNIQUE (storage_key)`.

### public.item_messages

| Column       | PostgreSQL type | Nullable | Default           |
| ------------ | --------------- | -------- | ----------------- |
| id           | uuid | NO       | gen_random_uuid() |
| item_id      | uuid | NO       | —                 |
| sender_id    | uuid | NO       | —                 |
| receiver_id  | uuid | NO       | —                 |
| message_text | text | NO       | —                 |
| is_read      | boolean | YES      | false             |
| sent_at      | timestamp with time zone | YES      | now()             |

Constraints (including exact referential actions):

- `item_messages_item_id_fkey`: `FOREIGN KEY (item_id) REFERENCES lost_items(id) ON DELETE CASCADE`.
- `item_messages_pkey`: `PRIMARY KEY (id)`.
- `item_messages_receiver_id_fkey`: `FOREIGN KEY (receiver_id) REFERENCES profiles(id) ON DELETE CASCADE`.
- `item_messages_sender_id_fkey`: `FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE`.

### public.lost_items

| Column         | PostgreSQL type | Nullable | Default                   |
| -------------- | --------------- | -------- | ------------------------- |
| id             | uuid | NO       | gen_random_uuid()         |
| user_id        | uuid | NO       | —                         |
| title          | character varying(255) | NO       | —                         |
| description    | text | NO       | —                         |
| category       | character varying(100) | NO       | —                         |
| location       | character varying(255) | NO       | —                         |
| item_image_url | text | YES      | —                         |
| status         | character varying(50) | YES      | 'lost'::character varying |
| date_lost      | timestamp with time zone | YES      | —                         |
| reward_offered | character varying(255) | YES      | —                         |
| created_at     | timestamp with time zone | YES      | now()                     |
| updated_at     | timestamp with time zone | YES      | now()                     |
| claimed_at     | timestamp with time zone | YES      | —                         |
| expires_at     | timestamp with time zone | YES      | —                         |
| message_count  | integer | YES      | 0                         |

Constraints (including exact referential actions):

- `lost_items_pkey`: `PRIMARY KEY (id)`.
- `lost_items_status_check`: `CHECK (((status)::text = ANY ((ARRAY['lost'::character varying, 'found'::character varying, 'claimed'::character varying])::text[])))`.
- `lost_items_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE`.

### public.lost_items_archive

| Column         | PostgreSQL type | Nullable | Default                   |
| -------------- | --------------- | -------- | ------------------------- |
| id             | uuid | NO       | gen_random_uuid()         |
| user_id        | uuid | NO       | —                         |
| title          | character varying(255) | NO       | —                         |
| description    | text | NO       | —                         |
| category       | character varying(100) | NO       | —                         |
| location       | character varying(255) | NO       | —                         |
| item_image_url | text | YES      | —                         |
| status         | character varying(50) | YES      | 'lost'::character varying |
| date_lost      | timestamp with time zone | YES      | —                         |
| reward_offered | character varying(255) | YES      | —                         |
| created_at     | timestamp with time zone | YES      | now()                     |
| updated_at     | timestamp with time zone | YES      | now()                     |
| claimed_at     | timestamp with time zone | YES      | —                         |
| expires_at     | timestamp with time zone | YES      | —                         |
| message_count  | integer | YES      | 0                         |
| archived_at    | timestamp with time zone | YES      | now()                     |
| archive_reason | character varying(100) | YES      | —                         |

Constraints (including exact referential actions):

- `lost_items_archive_pkey`: `PRIMARY KEY (id)`.
- `lost_items_archive_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`.
- `lost_items_status_check`: `CHECK (((status)::text = ANY ((ARRAY['lost'::character varying, 'found'::character varying, 'claimed'::character varying])::text[])))`.

### public.profiles

| Column           | PostgreSQL type | Nullable | Default         |
| ---------------- | --------------- | -------- | --------------- |
| id               | uuid | NO       | —               |
| name             | text | NO       | —               |
| email            | text | NO       | —               |
| roll_number      | text | YES      | —               |
| semester         | integer | YES      | —               |
| branch           | text | YES      | —               |
| role             | text | YES      | 'student'::text |
| profile_picture  | text | YES      | —               |
| reputation_score | integer | YES      | 0               |
| created_at       | timestamp with time zone | YES      | now()           |
| last_login       | timestamp with time zone | YES      | now()           |
| updated_at       | timestamp with time zone | YES      | now()           |

Constraints (including exact referential actions):

- `profiles_branch_check`: `CHECK ((branch = ANY (ARRAY['CSE'::text, 'ECE'::text, 'EEE'::text, 'ME'::text, 'CE'::text, 'IT'::text, 'AI/ML'::text, 'Data Science'::text])))`.
- `profiles_email_key`: `UNIQUE (email)`.
- `profiles_id_fkey`: `FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE`.
- `profiles_pkey`: `PRIMARY KEY (id)`.
- `profiles_role_check`: `CHECK ((role = ANY (ARRAY['student'::text, 'admin'::text, 'moderator'::text])))`.
- `profiles_semester_check`: `CHECK (((semester >= 1) AND (semester <= 8)))`.

### public.ratings

| Column      | PostgreSQL type | Nullable | Default           |
| ----------- | --------------- | -------- | ----------------- |
| id          | uuid | NO       | gen_random_uuid() |
| resource_id | uuid | NO       | —                 |
| user_id     | uuid | NO       | —                 |
| rating      | integer | NO       | —                 |
| comment     | text | YES      | —                 |
| created_at  | timestamp with time zone | YES      | now()             |
| updated_at  | timestamp with time zone | YES      | now()             |

Constraints (including exact referential actions):

- `ratings_pkey`: `PRIMARY KEY (id)`.
- `ratings_rating_check`: `CHECK (((rating >= 1) AND (rating <= 5)))`.
- `ratings_resource_id_fkey`: `FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE`.
- `ratings_resource_id_user_id_key`: `UNIQUE (resource_id, user_id)`.
- `ratings_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE`.

### public.resource_view_sessions

| Column      | PostgreSQL type | Nullable | Default |
| ----------- | --------------- | -------- | ------- |
| resource_id | uuid | NO       | —       |
| session_id  | uuid | NO       | —       |

Constraints (including exact referential actions):

- `resource_view_sessions_pkey`: `PRIMARY KEY (resource_id, session_id)`.
- `resource_view_sessions_resource_id_fkey`: `FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE`.
- `resource_view_sessions_session_id_fkey`: `FOREIGN KEY (session_id) REFERENCES auth.sessions(id) ON DELETE CASCADE`.

### public.resources

| Column         | PostgreSQL type | Nullable | Default           |
| -------------- | --------------- | -------- | ----------------- |
| id             | uuid | NO       | gen_random_uuid() |
| title          | text | NO       | —                 |
| description    | text | YES      | —                 |
| category       | text | NO       | —                 |
| subject        | text | NO       | —                 |
| semester       | integer | YES      | —                 |
| branch         | text | YES      | —                 |
| file_url       | text | NO       | —                 |
| file_name      | text | NO       | —                 |
| file_size      | integer | YES      | —                 |
| file_type      | text | YES      | —                 |
| uploaded_by    | uuid | YES      | —                 |
| downloads      | integer | YES      | 0                 |
| views          | integer | YES      | 0                 |
| average_rating | numeric(3,2) | YES      | 0.00              |
| rating_count   | integer | YES      | 0                 |
| tags           | text[] | YES      | —                 |
| verified       | boolean | YES      | false             |
| created_at     | timestamp with time zone | YES      | now()             |
| updated_at     | timestamp with time zone | YES      | now()             |

Constraints (including exact referential actions):

- `resources_branch_check`: `CHECK ((branch = ANY (ARRAY['CSE'::text, 'ECE'::text, 'EEE'::text, 'ME'::text, 'CE'::text, 'IT'::text, 'AI/ML'::text, 'Data Science'::text])))`.
- `resources_category_check`: `CHECK ((category = ANY (ARRAY['notes'::text, 'pyq'::text, 'assignment'::text, 'books'::text])))`.
- `resources_pkey`: `PRIMARY KEY (id)`.
- `resources_semester_check`: `CHECK (((semester >= 1) AND (semester <= 8)))`.
- `resources_uploaded_by_fkey`: `FOREIGN KEY (uploaded_by) REFERENCES profiles(id) ON DELETE SET NULL`.

### public.security_audit_log

| Column     | PostgreSQL type | Nullable | Default           |
| ---------- | --------------- | -------- | ----------------- |
| id         | uuid | NO       | gen_random_uuid() |
| event_type | text | NO       | —                 |
| severity   | text | NO       | —                 |
| user_id    | uuid | YES      | —                 |
| ip_address | text | YES      | —                 |
| user_agent | text | YES      | —                 |
| metadata   | jsonb | YES      | —                 |
| message    | text | YES      | —                 |
| created_at | timestamp with time zone | YES      | now()             |

Constraints (including exact referential actions):

- `security_audit_log_pkey`: `PRIMARY KEY (id)`.
- `security_audit_log_severity_check`: `CHECK ((severity = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text, 'critical'::text])))`.
- `security_audit_log_user_id_fkey`: `FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE`.

### Index inventory

Primary/unique indexes enforce identity and uniqueness; ordinary B-tree indexes support filters/order and existing full-text GIN indexes support their declared expressions. The catalog search uses ILIKE and does not automatically use a full-text expression index. Partial approved-claim uniqueness protects decisions even when multiple application requests conflict.

| Table                                  | Index                                      | Definition                                                                                                                                                                                                                                   |
| -------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| auth.account_access                    | account_access_pkey                        | `CREATE UNIQUE INDEX account_access_pkey ON auth.account_access USING btree (user_id)`                                                                                                                                                       |
| auth.sessions                          | idx_auth_sessions_expires                  | `CREATE INDEX idx_auth_sessions_expires ON auth.sessions USING btree (expires_at)`                                                                                                                                                           |
| auth.sessions                          | idx_auth_sessions_token                    | `CREATE INDEX idx_auth_sessions_token ON auth.sessions USING btree (token)`                                                                                                                                                                  |
| auth.sessions                          | idx_auth_sessions_user_expires             | `CREATE INDEX idx_auth_sessions_user_expires ON auth.sessions USING btree (user_id, expires_at)`                                                                                                                                             |
| auth.sessions                          | sessions_pkey                              | `CREATE UNIQUE INDEX sessions_pkey ON auth.sessions USING btree (id)`                                                                                                                                                                        |
| auth.sessions                          | sessions_token_key                         | `CREATE UNIQUE INDEX sessions_token_key ON auth.sessions USING btree (token)`                                                                                                                                                                |
| auth.staff_action_credentials          | staff_action_credentials_pkey              | `CREATE UNIQUE INDEX staff_action_credentials_pkey ON auth.staff_action_credentials USING btree (user_id)`                                                                                                                                   |
| auth.users                             | idx_auth_users_confirmation_token          | `CREATE INDEX idx_auth_users_confirmation_token ON auth.users USING btree (confirmation_token) WHERE (confirmation_token IS NOT NULL)`                                                                                                       |
| auth.users                             | idx_auth_users_email                       | `CREATE INDEX idx_auth_users_email ON auth.users USING btree (lower(email))`                                                                                                                                                                 |
| auth.users                             | idx_auth_users_recovery_token              | `CREATE INDEX idx_auth_users_recovery_token ON auth.users USING btree (recovery_token) WHERE (recovery_token IS NOT NULL)`                                                                                                                   |
| auth.users                             | users_confirmation_token_key               | `CREATE UNIQUE INDEX users_confirmation_token_key ON auth.users USING btree (confirmation_token)`                                                                                                                                            |
| auth.users                             | users_email_key                            | `CREATE UNIQUE INDEX users_email_key ON auth.users USING btree (email)`                                                                                                                                                                      |
| auth.users                             | users_pkey                                 | `CREATE UNIQUE INDEX users_pkey ON auth.users USING btree (id)`                                                                                                                                                                              |
| auth.users                             | users_recovery_token_key                   | `CREATE UNIQUE INDEX users_recovery_token_key ON auth.users USING btree (recovery_token)`                                                                                                                                                    |
| public.assignments                     | assignments_pkey                           | `CREATE UNIQUE INDEX assignments_pkey ON public.assignments USING btree (id)`                                                                                                                                                                |
| public.assignments                     | idx_assignments_due_date                   | `CREATE INDEX idx_assignments_due_date ON public.assignments USING btree (due_date)`                                                                                                                                                         |
| public.assignments                     | idx_assignments_reminders                  | `CREATE INDEX idx_assignments_reminders ON public.assignments USING btree (reminder_sent, due_date) WHERE ((status <> 'completed'::text) AND (reminder_sent = false))`                                                                       |
| public.assignments                     | idx_assignments_status                     | `CREATE INDEX idx_assignments_status ON public.assignments USING btree (status)`                                                                                                                                                             |
| public.assignments                     | idx_assignments_user_due                   | `CREATE INDEX idx_assignments_user_due ON public.assignments USING btree (user_id, due_date)`                                                                                                                                                |
| public.assignments                     | idx_assignments_user_id                    | `CREATE INDEX idx_assignments_user_id ON public.assignments USING btree (user_id)`                                                                                                                                                           |
| public.assignments                     | idx_assignments_user_status                | `CREATE INDEX idx_assignments_user_status ON public.assignments USING btree (user_id, status)`                                                                                                                                               |
| public.assignments                     | idx_assignments_user_status_due            | `CREATE INDEX idx_assignments_user_status_due ON public.assignments USING btree (user_id, status, due_date)`                                                                                                                                 |
| public.campusconnect_migration_state   | campusconnect_migration_state_pkey         | `CREATE UNIQUE INDEX campusconnect_migration_state_pkey ON public.campusconnect_migration_state USING btree (id)`                                                                                                                            |
| public.campusconnect_schema_migrations | campusconnect_schema_migrations_pkey       | `CREATE UNIQUE INDEX campusconnect_schema_migrations_pkey ON public.campusconnect_schema_migrations USING btree (migration_name)`                                                                                                            |
| public.claims                          | claims_item_id_claimer_id_key              | `CREATE UNIQUE INDEX claims_item_id_claimer_id_key ON public.claims USING btree (item_id, claimer_id)`                                                                                                                                       |
| public.claims                          | claims_pkey                                | `CREATE UNIQUE INDEX claims_pkey ON public.claims USING btree (id)`                                                                                                                                                                          |
| public.claims                          | idx_claims_claimed_at                      | `CREATE INDEX idx_claims_claimed_at ON public.claims USING btree (claimed_at DESC)`                                                                                                                                                          |
| public.claims                          | idx_claims_claimer_id                      | `CREATE INDEX idx_claims_claimer_id ON public.claims USING btree (claimer_id)`                                                                                                                                                               |
| public.claims                          | idx_claims_item_id                         | `CREATE INDEX idx_claims_item_id ON public.claims USING btree (item_id)`                                                                                                                                                                     |
| public.claims                          | idx_claims_one_approved_per_item           | `CREATE UNIQUE INDEX idx_claims_one_approved_per_item ON public.claims USING btree (item_id) WHERE ((claim_status)::text = 'approved'::text)`                                                                                                |
| public.claims                          | idx_claims_status                          | `CREATE INDEX idx_claims_status ON public.claims USING btree (claim_status)`                                                                                                                                                                 |
| public.feedback                        | feedback_pkey                              | `CREATE UNIQUE INDEX feedback_pkey ON public.feedback USING btree (id)`                                                                                                                                                                      |
| public.feedback                        | idx_feedback_created_at                    | `CREATE INDEX idx_feedback_created_at ON public.feedback USING btree (created_at DESC)`                                                                                                                                                      |
| public.feedback                        | idx_feedback_resource_id                   | `CREATE INDEX idx_feedback_resource_id ON public.feedback USING btree (resource_id) WHERE (resource_id IS NOT NULL)`                                                                                                                         |
| public.feedback                        | idx_feedback_status                        | `CREATE INDEX idx_feedback_status ON public.feedback USING btree (status)`                                                                                                                                                                   |
| public.feedback                        | idx_feedback_status_created                | `CREATE INDEX idx_feedback_status_created ON public.feedback USING btree (status, created_at DESC)`                                                                                                                                          |
| public.feedback                        | idx_feedback_type                          | `CREATE INDEX idx_feedback_type ON public.feedback USING btree (type)`                                                                                                                                                                       |
| public.feedback                        | idx_feedback_user_id                       | `CREATE INDEX idx_feedback_user_id ON public.feedback USING btree (user_id)`                                                                                                                                                                 |
| public.file_assets                     | file_assets_pkey                           | `CREATE UNIQUE INDEX file_assets_pkey ON public.file_assets USING btree (id)`                                                                                                                                                                |
| public.file_assets                     | file_assets_storage_key_key                | `CREATE UNIQUE INDEX file_assets_storage_key_key ON public.file_assets USING btree (storage_key)`                                                                                                                                            |
| public.file_assets                     | idx_file_assets_expired_temporary          | `CREATE INDEX idx_file_assets_expired_temporary ON public.file_assets USING btree (expires_at) WHERE (status = 'temporary'::text)`                                                                                                           |
| public.file_assets                     | idx_file_assets_lost_item                  | `CREATE UNIQUE INDEX idx_file_assets_lost_item ON public.file_assets USING btree (lost_item_id) WHERE (lost_item_id IS NOT NULL)`                                                                                                            |
| public.file_assets                     | idx_file_assets_owner_status               | `CREATE INDEX idx_file_assets_owner_status ON public.file_assets USING btree (owner_id, status)`                                                                                                                                             |
| public.file_assets                     | idx_file_assets_pending_deletion           | `CREATE INDEX idx_file_assets_pending_deletion ON public.file_assets USING btree (created_at) WHERE (status = 'pending_deletion'::text)`                                                                                                     |
| public.file_assets                     | idx_file_assets_resource                   | `CREATE UNIQUE INDEX idx_file_assets_resource ON public.file_assets USING btree (resource_id) WHERE (resource_id IS NOT NULL)`                                                                                                               |
| public.item_messages                   | idx_item_messages_conversation             | `CREATE INDEX idx_item_messages_conversation ON public.item_messages USING btree (item_id, sent_at)`                                                                                                                                         |
| public.item_messages                   | idx_item_messages_item_id                  | `CREATE INDEX idx_item_messages_item_id ON public.item_messages USING btree (item_id)`                                                                                                                                                       |
| public.item_messages                   | idx_item_messages_receiver_id              | `CREATE INDEX idx_item_messages_receiver_id ON public.item_messages USING btree (receiver_id)`                                                                                                                                               |
| public.item_messages                   | idx_item_messages_sender_id                | `CREATE INDEX idx_item_messages_sender_id ON public.item_messages USING btree (sender_id)`                                                                                                                                                   |
| public.item_messages                   | idx_item_messages_sent_at_desc             | `CREATE INDEX idx_item_messages_sent_at_desc ON public.item_messages USING btree (sent_at DESC)`                                                                                                                                             |
| public.item_messages                   | idx_item_messages_unread                   | `CREATE INDEX idx_item_messages_unread ON public.item_messages USING btree (receiver_id, is_read) WHERE (is_read = false)`                                                                                                                   |
| public.item_messages                   | item_messages_pkey                         | `CREATE UNIQUE INDEX item_messages_pkey ON public.item_messages USING btree (id)`                                                                                                                                                            |
| public.lost_items                      | idx_lost_items_category                    | `CREATE INDEX idx_lost_items_category ON public.lost_items USING btree (category)`                                                                                                                                                           |
| public.lost_items                      | idx_lost_items_category_created            | `CREATE INDEX idx_lost_items_category_created ON public.lost_items USING btree (category, created_at DESC)`                                                                                                                                  |
| public.lost_items                      | idx_lost_items_claimed_at                  | `CREATE INDEX idx_lost_items_claimed_at ON public.lost_items USING btree (claimed_at) WHERE (claimed_at IS NOT NULL)`                                                                                                                        |
| public.lost_items                      | idx_lost_items_created_at_desc             | `CREATE INDEX idx_lost_items_created_at_desc ON public.lost_items USING btree (created_at DESC)`                                                                                                                                             |
| public.lost_items                      | idx_lost_items_expires_at                  | `CREATE INDEX idx_lost_items_expires_at ON public.lost_items USING btree (expires_at)`                                                                                                                                                       |
| public.lost_items                      | idx_lost_items_location                    | `CREATE INDEX idx_lost_items_location ON public.lost_items USING gin (to_tsvector('english'::regconfig, (location)::text))`                                                                                                                  |
| public.lost_items                      | idx_lost_items_message_count               | `CREATE INDEX idx_lost_items_message_count ON public.lost_items USING btree (message_count)`                                                                                                                                                 |
| public.lost_items                      | idx_lost_items_search                      | `CREATE INDEX idx_lost_items_search ON public.lost_items USING gin (to_tsvector('english'::regconfig, (((title)::text \|\| ' '::text) \|\| description)))`                                                                                   |
| public.lost_items                      | idx_lost_items_status                      | `CREATE INDEX idx_lost_items_status ON public.lost_items USING btree (status)`                                                                                                                                                               |
| public.lost_items                      | idx_lost_items_status_created              | `CREATE INDEX idx_lost_items_status_created ON public.lost_items USING btree (status, created_at DESC)`                                                                                                                                      |
| public.lost_items                      | idx_lost_items_user_id                     | `CREATE INDEX idx_lost_items_user_id ON public.lost_items USING btree (user_id)`                                                                                                                                                             |
| public.lost_items                      | lost_items_pkey                            | `CREATE UNIQUE INDEX lost_items_pkey ON public.lost_items USING btree (id)`                                                                                                                                                                  |
| public.lost_items_archive              | lost_items_archive_category_created_at_idx | `CREATE INDEX lost_items_archive_category_created_at_idx ON public.lost_items_archive USING btree (category, created_at DESC)`                                                                                                               |
| public.lost_items_archive              | lost_items_archive_category_idx            | `CREATE INDEX lost_items_archive_category_idx ON public.lost_items_archive USING btree (category)`                                                                                                                                           |
| public.lost_items_archive              | lost_items_archive_created_at_idx          | `CREATE INDEX lost_items_archive_created_at_idx ON public.lost_items_archive USING btree (created_at DESC)`                                                                                                                                  |
| public.lost_items_archive              | lost_items_archive_pkey                    | `CREATE UNIQUE INDEX lost_items_archive_pkey ON public.lost_items_archive USING btree (id)`                                                                                                                                                  |
| public.lost_items_archive              | lost_items_archive_status_created_at_idx   | `CREATE INDEX lost_items_archive_status_created_at_idx ON public.lost_items_archive USING btree (status, created_at DESC)`                                                                                                                   |
| public.lost_items_archive              | lost_items_archive_status_idx              | `CREATE INDEX lost_items_archive_status_idx ON public.lost_items_archive USING btree (status)`                                                                                                                                               |
| public.lost_items_archive              | lost_items_archive_to_tsvector_idx         | `CREATE INDEX lost_items_archive_to_tsvector_idx ON public.lost_items_archive USING gin (to_tsvector('english'::regconfig, (location)::text))`                                                                                               |
| public.lost_items_archive              | lost_items_archive_to_tsvector_idx1        | `CREATE INDEX lost_items_archive_to_tsvector_idx1 ON public.lost_items_archive USING gin (to_tsvector('english'::regconfig, (((title)::text \|\| ' '::text) \|\| description)))`                                                             |
| public.lost_items_archive              | lost_items_archive_user_id_idx             | `CREATE INDEX lost_items_archive_user_id_idx ON public.lost_items_archive USING btree (user_id)`                                                                                                                                             |
| public.profiles                        | idx_profiles_created_at                    | `CREATE INDEX idx_profiles_created_at ON public.profiles USING btree (created_at DESC)`                                                                                                                                                      |
| public.profiles                        | idx_profiles_email_unique                  | `CREATE UNIQUE INDEX idx_profiles_email_unique ON public.profiles USING btree (lower(email))`                                                                                                                                                |
| public.profiles                        | idx_profiles_role                          | `CREATE INDEX idx_profiles_role ON public.profiles USING btree (role) WHERE (role = ANY (ARRAY['admin'::text, 'moderator'::text]))`                                                                                                          |
| public.profiles                        | idx_profiles_roll_number_unique            | `CREATE UNIQUE INDEX idx_profiles_roll_number_unique ON public.profiles USING btree (roll_number) WHERE (roll_number IS NOT NULL)`                                                                                                           |
| public.profiles                        | profiles_email_key                         | `CREATE UNIQUE INDEX profiles_email_key ON public.profiles USING btree (email)`                                                                                                                                                              |
| public.profiles                        | profiles_pkey                              | `CREATE UNIQUE INDEX profiles_pkey ON public.profiles USING btree (id)`                                                                                                                                                                      |
| public.ratings                         | idx_ratings_resource_id                    | `CREATE INDEX idx_ratings_resource_id ON public.ratings USING btree (resource_id)`                                                                                                                                                           |
| public.ratings                         | idx_ratings_user_id                        | `CREATE INDEX idx_ratings_user_id ON public.ratings USING btree (user_id)`                                                                                                                                                                   |
| public.ratings                         | ratings_pkey                               | `CREATE UNIQUE INDEX ratings_pkey ON public.ratings USING btree (id)`                                                                                                                                                                        |
| public.ratings                         | ratings_resource_id_user_id_key            | `CREATE UNIQUE INDEX ratings_resource_id_user_id_key ON public.ratings USING btree (resource_id, user_id)`                                                                                                                                   |
| public.resource_view_sessions          | idx_resource_view_sessions_session_id      | `CREATE INDEX idx_resource_view_sessions_session_id ON public.resource_view_sessions USING btree (session_id)`                                                                                                                               |
| public.resource_view_sessions          | resource_view_sessions_pkey                | `CREATE UNIQUE INDEX resource_view_sessions_pkey ON public.resource_view_sessions USING btree (resource_id, session_id)`                                                                                                                     |
| public.resources                       | idx_resources_branch                       | `CREATE INDEX idx_resources_branch ON public.resources USING btree (branch) WHERE (branch IS NOT NULL)`                                                                                                                                      |
| public.resources                       | idx_resources_branch_created               | `CREATE INDEX idx_resources_branch_created ON public.resources USING btree (branch, created_at DESC) WHERE (branch IS NOT NULL)`                                                                                                             |
| public.resources                       | idx_resources_category                     | `CREATE INDEX idx_resources_category ON public.resources USING btree (category)`                                                                                                                                                             |
| public.resources                       | idx_resources_category_created             | `CREATE INDEX idx_resources_category_created ON public.resources USING btree (category, created_at DESC)`                                                                                                                                    |
| public.resources                       | idx_resources_created_at_desc              | `CREATE INDEX idx_resources_created_at_desc ON public.resources USING btree (created_at DESC)`                                                                                                                                               |
| public.resources                       | idx_resources_search                       | `CREATE INDEX idx_resources_search ON public.resources USING gin (to_tsvector('english'::regconfig, ((((COALESCE(title, ''::text) \|\| ' '::text) \|\| COALESCE(subject, ''::text)) \|\| ' '::text) \|\| COALESCE(description, ''::text))))` |
| public.resources                       | idx_resources_semester                     | `CREATE INDEX idx_resources_semester ON public.resources USING btree (semester) WHERE (semester IS NOT NULL)`                                                                                                                                |
| public.resources                       | idx_resources_semester_created             | `CREATE INDEX idx_resources_semester_created ON public.resources USING btree (semester, created_at DESC) WHERE (semester IS NOT NULL)`                                                                                                       |
| public.resources                       | idx_resources_subject                      | `CREATE INDEX idx_resources_subject ON public.resources USING btree (subject)`                                                                                                                                                               |
| public.resources                       | idx_resources_uploaded_by                  | `CREATE INDEX idx_resources_uploaded_by ON public.resources USING btree (uploaded_by)`                                                                                                                                                       |
| public.resources                       | idx_resources_verified                     | `CREATE INDEX idx_resources_verified ON public.resources USING btree (verified) WHERE (verified = true)`                                                                                                                                     |
| public.resources                       | resources_pkey                             | `CREATE UNIQUE INDEX resources_pkey ON public.resources USING btree (id)`                                                                                                                                                                    |
| public.security_audit_log              | idx_security_audit_log_created_at          | `CREATE INDEX idx_security_audit_log_created_at ON public.security_audit_log USING btree (created_at DESC)`                                                                                                                                  |
| public.security_audit_log              | idx_security_audit_log_event_type          | `CREATE INDEX idx_security_audit_log_event_type ON public.security_audit_log USING btree (event_type)`                                                                                                                                       |
| public.security_audit_log              | idx_security_audit_log_ip_address          | `CREATE INDEX idx_security_audit_log_ip_address ON public.security_audit_log USING btree (ip_address) WHERE (ip_address IS NOT NULL)`                                                                                                        |
| public.security_audit_log              | idx_security_audit_log_severity            | `CREATE INDEX idx_security_audit_log_severity ON public.security_audit_log USING btree (severity)`                                                                                                                                           |
| public.security_audit_log              | idx_security_audit_log_user_id             | `CREATE INDEX idx_security_audit_log_user_id ON public.security_audit_log USING btree (user_id)`                                                                                                                                             |
| public.security_audit_log              | security_audit_log_pkey                    | `CREATE UNIQUE INDEX security_audit_log_pkey ON public.security_audit_log USING btree (id)`                                                                                                                                                  |

### Trigger inventory

Triggers enforce profile creation, timestamps, ratings, item expiry/claims/messages, file retirement and credential revocation. The exact trigger attachment below matters: a route check alone does not establish a database invariant.

| Table                | Trigger definition                                                                                                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| auth.account_access  | `CREATE TRIGGER revoke_staff_action_credential_on_suspension AFTER INSERT OR UPDATE ON auth.account_access FOR EACH ROW EXECUTE FUNCTION auth.revoke_staff_action_credential_on_suspension()` |
| auth.users           | `CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user()`                                                                              |
| auth.users           | `CREATE TRIGGER update_auth_users_updated_at BEFORE UPDATE ON auth.users FOR EACH ROW EXECUTE FUNCTION auth.update_updated_at_column()`                                                       |
| public.assignments   | `CREATE TRIGGER update_assignments_updated_at BEFORE UPDATE ON public.assignments FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()`                                                   |
| public.claims        | `CREATE TRIGGER check_claim_decision_trigger BEFORE UPDATE OF claim_status ON public.claims FOR EACH ROW EXECUTE FUNCTION check_claim_decision()`                                             |
| public.claims        | `CREATE TRIGGER check_existing_claim_trigger BEFORE INSERT ON public.claims FOR EACH ROW EXECUTE FUNCTION check_existing_claim()`                                                             |
| public.claims        | `CREATE TRIGGER resolve_claims_for_winner_trigger AFTER UPDATE OF claim_status ON public.claims FOR EACH ROW EXECUTE FUNCTION resolve_claims_for_winner()`                                    |
| public.feedback      | `CREATE TRIGGER update_feedback_updated_at BEFORE UPDATE ON public.feedback FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()`                                                         |
| public.item_messages | `CREATE TRIGGER check_message_limit_trigger BEFORE INSERT ON public.item_messages FOR EACH ROW EXECUTE FUNCTION check_message_limit()`                                                        |
| public.item_messages | `CREATE TRIGGER open_claim_conversation_after_owner_reply_trigger AFTER INSERT ON public.item_messages FOR EACH ROW EXECUTE FUNCTION open_claim_conversation_after_owner_reply()`             |
| public.item_messages | `CREATE TRIGGER update_message_count_trigger AFTER INSERT ON public.item_messages FOR EACH ROW EXECUTE FUNCTION update_item_message_count()`                                                  |
| public.lost_items    | `CREATE TRIGGER set_claimed_at_trigger BEFORE UPDATE ON public.lost_items FOR EACH ROW EXECUTE FUNCTION set_claimed_timestamp()`                                                              |
| public.lost_items    | `CREATE TRIGGER set_lost_item_expiry BEFORE INSERT ON public.lost_items FOR EACH ROW EXECUTE FUNCTION set_item_expiry()`                                                                      |
| public.lost_items    | `CREATE TRIGGER update_lost_items_updated_at BEFORE UPDATE ON public.lost_items FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()`                                                     |
| public.profiles      | `CREATE TRIGGER queue_user_files_for_deletion BEFORE DELETE ON public.profiles FOR EACH ROW EXECUTE FUNCTION queue_user_files_for_deletion()`                                                 |
| public.profiles      | `CREATE TRIGGER revoke_staff_action_credential_on_role_change AFTER UPDATE OF role ON public.profiles FOR EACH ROW EXECUTE FUNCTION auth.revoke_staff_action_credential_on_role_change()`     |
| public.profiles      | `CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()`                                                         |
| public.ratings       | `CREATE TRIGGER update_rating_trigger AFTER INSERT OR DELETE OR UPDATE ON public.ratings FOR EACH ROW EXECUTE FUNCTION update_resource_rating()`                                              |
| public.ratings       | `CREATE TRIGGER update_ratings_updated_at BEFORE UPDATE ON public.ratings FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()`                                                           |
| public.resources     | `CREATE TRIGGER update_resources_updated_at BEFORE UPDATE ON public.resources FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()`                                                       |

### Functions and views

The following application functions are defined by initialization/migrations. Security-definer functions execute with owner authority; fixed search paths and EXECUTE grants restrict their boundary. Runtime roles and application ownership still apply as described in [Security](SECURITY.md).

| Function                                                                                             | Security definer | Function settings                             |
| ---------------------------------------------------------------------------------------------------- | ---------------- | --------------------------------------------- |
| auth.admin_manage_user(p_actor_id uuid, p_target_id uuid, p_action text, p_role text, p_reason text) | true             | search_path=pg_catalog, public, auth, pg_temp |
| auth.cleanup_expired_sessions()                                                                      | true             | search_path=pg_catalog, auth, pg_temp         |
| auth.revoke_staff_action_credential_on_role_change()                                                 | true             | search_path=pg_catalog, auth, pg_temp         |
| auth.revoke_staff_action_credential_on_suspension()                                                  | true             | search_path=pg_catalog, auth, pg_temp         |
| auth.uid()                                                                                           | true             | search_path=pg_catalog                        |
| auth.update_updated_at_column()                                                                      | false            | inherits session unless SQL sets otherwise    |
| public.check_claim_decision()                                                                        | false            | inherits session unless SQL sets otherwise    |
| public.check_existing_claim()                                                                        | false            | inherits session unless SQL sets otherwise    |
| public.check_message_limit()                                                                         | false            | inherits session unless SQL sets otherwise    |
| public.cleanup_expired_items()                                                                       | true             | search_path=pg_catalog, public                |
| public.cleanup_old_audit_logs()                                                                      | true             | search_path=pg_catalog, public, pg_temp       |
| public.handle_new_user()                                                                             | true             | search_path=public                            |
| public.open_claim_conversation_after_owner_reply()                                                   | false            | inherits session unless SQL sets otherwise    |
| public.queue_user_files_for_deletion()                                                               | true             | search_path=pg_catalog, public                |
| public.resolve_claims_for_winner()                                                                   | false            | inherits session unless SQL sets otherwise    |
| public.set_claimed_timestamp()                                                                       | false            | inherits session unless SQL sets otherwise    |
| public.set_item_expiry()                                                                             | false            | inherits session unless SQL sets otherwise    |
| public.update_item_message_count()                                                                   | false            | inherits session unless SQL sets otherwise    |
| public.update_resource_rating()                                                                      | false            | inherits session unless SQL sets otherwise    |
| public.update_updated_at_column()                                                                    | false            | inherits session unless SQL sets otherwise    |

No application views were present in the initialized auth/public catalog.

Database guarantees include primary/foreign-key identity, unique requester/item and reviewer/resource pairs, at most one approved claim, session-token digest format, guarded message admission and transaction rollback. Authentication, per-user ownership under the shared app role, trusted ingress, private bucket policy and physical storage durability require application or operational controls. File bytes are outside PostgreSQL transactions.
