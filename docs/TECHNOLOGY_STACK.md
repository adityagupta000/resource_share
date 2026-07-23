# Technology Stack

> All technologies, frameworks, and libraries used in CampusConnect

---

## Frontend

### Core

| Technology     | Version | Role                                                        |
| -------------- | ------- | ----------------------------------------------------------- |
| **Next.js**    | 16      | React framework — App Router, API routes, standalone output |
| **React**      | 18.2.0  | UI library — Server Components + Client Components          |
| **TypeScript** | 5.x     | Static types, strict mode, path aliases (`@/*`)             |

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

| Technology                | Role                                                        |
| ------------------------- | ----------------------------------------------------------- |
| **Supabase Storage**      | Study materials, avatars, feedback attachments              |
| **@supabase/supabase-js** | Storage SDK only — used for file upload/delete in one route |

Supabase is **not** used for auth, sessions, or database.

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

| Technology         | Role                                          |
| ------------------ | --------------------------------------------- |
| **Docker**         | Multi-stage builds, health checks             |
| **Docker Compose** | Service orchestration (app, db, cron, backup) |

### Docker Images

| Stage     | Base image                             | Purpose                                     |
| --------- | -------------------------------------- | ------------------------------------------- |
| `builder` | `node:22-alpine` + `python3 make g++`  | Compile argon2 native addon + Next.js build |
| `runner`  | `node:22-alpine`                       | Lean production image                       |
| `cron`    | `node:22-alpine`                       | Cleanup scheduler (`--ignore-scripts`)      |
| `backup`  | `node:22-alpine` + `postgresql-client` | Daily `pg_dump`                             |

`node:22-alpine` is required (not 20) because Node.js 22 bundles official headers needed by `node-gyp` for the argon2 native addon.

---

## Development Tools

| Tool                    | Role                                 |
| ----------------------- | ------------------------------------ |
| **ESLint**              | Linting — Next.js + TypeScript rules |
| **Prettier**            | Code formatting                      |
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

```text
Client (Browser)
  React 18 + Next.js 16 + TypeScript
  Tailwind CSS v4 + shadcn/ui
  Zod validation + Lucide icons

Next.js Server (Node.js 22, Docker)
  API Routes + Server Components
  Middleware (JWT + CSRF + rate limit)
  Argon2id hashing + JWT (HS256)

PostgreSQL 17 (Docker, self-hosted)
  12 tables, 2 schemas
  RLS on all user-data tables
  55 indexes, 5 GIN full-text, 14 triggers

Supabase Storage (file uploads only)
  Study materials, avatars, feedback files
```

---

## Key Technology Decisions

**Why Argon2id over bcrypt?**
Argon2id is memory-hard — it forces high RAM usage per hashing attempt, defeating GPU/ASIC cracking rigs. bcrypt is only compute-hard. OWASP now recommends Argon2id as the primary choice.

**Why self-hosted auth over Supabase Auth?**
Full control over session management, no dependency on an external service for auth, and the ability to revoke sessions server-side by deleting the `auth.sessions` row.

**Why Node.js 22 (not 20)?**
The `argon2` package is a native C++ addon built by `node-gyp`. On `node:20-alpine`, the official Node.js headers are not bundled, causing `node-gyp` to fetch them from `unofficial-builds.nodejs.org`, which times out in Docker build environments. `node:22-alpine` bundles the headers and compiles cleanly.

**Why PostgreSQL direct queries (no ORM)?**
The application uses `pg` (node-postgres) with parameterized queries. No ORM overhead, full control over query plans, and RLS policies are applied at the database level.

---

## Related Documentation

- [Architecture](ARCHITECTURE.md)
- [Security](SECURITY.md)
- [Docker Guide](DOCKER_GUIDE.md)
- [Getting Started](GETTING_STARTED.md)
