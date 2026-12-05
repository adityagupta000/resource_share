# Technology Stack

> All technologies, frameworks, and libraries used in CampusConnect

---

## Frontend

### Core

| Technology     | Version       | Role                                                        |
| -------------- | ------------- | ----------------------------------------------------------- |
| **Next.js**    | 16            | React framework — App Router, API routes, standalone output |
| **React**      | See lockfile¹ | UI library — Server Components + Client Components          |
| **TypeScript** | 5.x           | Static types, strict mode, path aliases (`@/*`)             |

¹ The supplied stack table lists React 18.2.0. The supplied README and architecture guide list React 19, and the tracked repository inventory records React 19.3.1 for its snapshot. Use the target revision’s lockfile for the installed version.

### Styling and UI

| Technology       | Version | Role                                           |
| ---------------- | ------- | ---------------------------------------------- |
| **Tailwind CSS** | v4      | Utility-first CSS, dark mode                   |
| **shadcn/ui**    | latest  | Accessible component library built on Radix UI |
| **Lucide React** | latest  | Icon library (tree-shakeable, 1000+ icons)     |

### Forms and Validation

| Technology          | Role                                                      |
| ------------------- | --------------------------------------------------------- |
| **Zod**             | Runtime schema validation; used on both client and server |
| **React Hook Form** | Form state management with minimal re-renders             |

---

## Backend

### Runtime and Framework

| Technology             | Version | Role                                                        |
| ---------------------- | ------- | ----------------------------------------------------------- |
| **Node.js**            | 22      | JavaScript runtime (all Docker stages use `node:22-alpine`) |
| **Next.js API Routes** | 16      | File-system based API endpoints                             |

### Authentication

| Technology                 | Role                                          |
| -------------------------- | --------------------------------------------- |
| **argon2** (`node-argon2`) | Argon2id password hashing — m=64MiB, t=3, p=4 |
| **jose**                   | JWT signing (HS256) and verification          |
| **node crypto** (built-in) | CSRF token generation, password reset tokens  |

No Supabase Auth. All authentication is self-hosted using [lib/auth/self-hosted.ts](../lib/auth/self-hosted.ts).

### Database

| Technology             | Version | Role                                           |
| ---------------------- | ------- | ---------------------------------------------- |
| **PostgreSQL**         | 17      | Primary database — self-hosted in Docker       |
| **pg** (node-postgres) | latest  | Direct SQL queries, connection pooling, no ORM |

### File Storage

| Technology             | Role                                           |
| ---------------------- | ---------------------------------------------- |
| **Private filesystem** | New uploads; mounted storage volume in Compose |

The Supabase SDK is not a runtime dependency. The legacy
[`lib/supabase/client.ts`](../lib/supabase/client.ts) import path is a
compatibility adapter still used by the dashboard sidebar; it delegates to
the self-hosted auth client. Supabase services are not used for uploads,
authentication, sessions, or the database.

---

## Security Libraries

| Library       | Role                                              |
| ------------- | ------------------------------------------------- |
| `node-argon2` | Native C++ addon; Argon2id password hashing       |
| `jose`        | JWT sign/verify                                   |
| `node crypto` | CSRF tokens (256-bit), reset tokens (64-char hex) |
| Zod           | Input validation at API boundaries                |

---

## Infrastructure

### Containerization

| Technology         | Role                                                 |
| ------------------ | ---------------------------------------------------- |
| **Docker**         | Multi-stage builds, health checks                    |
| **Docker Compose** | Local orchestration (app, db, cron, backup, Mailpit) |

### Docker Images

| Stage     | Base image                             | Purpose                                     |
| --------- | -------------------------------------- | ------------------------------------------- |
| `builder` | `node:22-alpine` + `python3 make g++`  | Compile argon2 native addon + Next.js build |
| `runner`  | `node:22-alpine`                       | Lean production image                       |
| `cron`    | `node:22-alpine`                       | Cleanup scheduler (`--ignore-scripts`)      |
| `backup`  | `node:22-alpine` + `postgresql-client` | On-demand paired database and upload backup |

The supported Node.js runtime is 22.13 or newer, matching the locked
`pdfjs-dist` runtime requirement.

---

## Development Tools

| Tool                    | Role                                 |
| ----------------------- | ------------------------------------ |
| **ESLint**              | Linting — Next.js + TypeScript rules |
| **TypeScript compiler** | Static type checking                 |

---

## Testing

| Tool                       | Role                                         |
| -------------------------- | -------------------------------------------- |
| **Jest 29**                | Unit and integration tests                   |
| **@testing-library/react** | Component tests                              |
| **Playwright**             | End-to-end tests (Chromium, Firefox, WebKit) |

---

## Build Tools

| Tool        | Role                                                                   |
| ----------- | ---------------------------------------------------------------------- |
| **SWC**     | TypeScript/JS compilation (built into Next.js, ~20x faster than Babel) |
| **PostCSS** | CSS processing for Tailwind                                            |
| **npm**     | Package manager                                                        |

---

## Utility Libraries

| Library          | Role                                  |
| ---------------- | ------------------------------------- |
| `clsx`           | Conditional className composition     |
| `tailwind-merge` | Resolves conflicting Tailwind classes |
| `date-fns`       | Date formatting/manipulation          |

---

## Production Stack Summary

| Layer                 | Responsibilities                                                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser               | React, Next.js 16, TypeScript, Tailwind CSS v4, shadcn/ui, Zod and Lucide                                                                                              |
| Node.js 22.13+ server | API routes and server components. Proxy JWT precheck, security headers and CSRF cookies. Route-specific session, role, CSRF and quota checks. Argon2id and HS256 JWTs. |
| PostgreSQL 17         | Auth and public schemas, row-level policies, indexes and full-text search                                                                                              |
| Private storage       | Authenticated file routes over local filesystem or S3-compatible storage                                                                                               |

---

## Key Technology Decisions

**Why Argon2id over bcrypt?**
Argon2id is memory-hard — it forces high RAM usage per hashing attempt, increasing the cost of offline guessing. bcrypt is only compute-hard. OWASP now recommends Argon2id as the primary choice.

**Why self-hosted auth over Supabase Auth?**
Full control over session management, no dependency on an external service for auth, and the ability to revoke sessions server-side by deleting the `auth.sessions` row.

**Why Node.js 22.13 or newer?**
The locked `pdfjs-dist` release requires Node.js 22.13 or newer. The Dockerfile
uses the Node.js 22 Alpine image for the Argon2 native addon build and runtime.

**Why PostgreSQL direct queries (no ORM)?**
The application uses `pg` (node-postgres) with parameterized queries. No ORM overhead, full control over query plans, and role-scoped grants/RLS are applied at the database level. Deployed web requests share the app login; per-student ownership is enforced by authenticated application queries, not by per-user database identities. Bare local Node.js development may fall back to `DB_USER`.

---

## Related Documentation

- [Architecture](ARCHITECTURE.md)
- [Security](SECURITY.md)
- [Docker Guide](DOCKER_GUIDE.md)
- [Getting Started](DOCKER_GUIDE.md)
