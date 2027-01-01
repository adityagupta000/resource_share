# Technology Stack

> All technologies, frameworks, and libraries used in CampusConnect

---

## Frontend

### Core

| Technology     | Version | Role                                                        |
| -------------- | ------- | ----------------------------------------------------------- |
| **Next.js**    | 16      | React framework — App Router, API routes, standalone output |
| **React**      | 19.3.1  | UI library — Server Components + Client Components          |
| **TypeScript** | 5.x     | Static types, strict mode, path aliases (`@/*`)             |

Versions below are lockfile resolutions at the documented source base, not mutable registry lockfile versions.

### Styling and UI

| Technology       | Version  | Role                                           |
| ---------------- | -------- | ---------------------------------------------- |
| **Tailwind CSS** | v4       | Utility-first CSS, dark mode                   |
| **shadcn/ui**    | lockfile | Accessible component library built on Radix UI |
| **Lucide React** | lockfile | Icon library (tree-shakeable, icons)           |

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

| Technology             | Version  | Role                                           |
| ---------------------- | -------- | ---------------------------------------------- |
| **PostgreSQL**         | 17       | Primary database — self-hosted in Docker       |
| **pg** (node-postgres) | lockfile | Direct SQL queries, connection pooling, no ORM |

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
| **Jest 30.4.1**            | Unit and integration tests                   |
| **@testing-library/react** | Component tests                              |
| **Playwright**             | End-to-end tests (Chromium, Firefox, WebKit) |

---

## Build Tools

| Tool        | Role                                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **SWC**     | TypeScript/JS compilation (built into Next.js, compiled framework tooling; no project-specific compiler speed ratio measured) |
| **PostCSS** | CSS processing for Tailwind                                                                                                   |
| **npm**     | Package manager                                                                                                               |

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
| PostgreSQL 17         | Auth and public schemas, row-level policies, B-tree/GIN indexes; resource listing uses escaped substring search rather than full-text token search                     |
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


## Exact locked direct dependency inventory

At source base `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`, versions below come from `package-lock.json` package entries, not semver ranges or registry latest. `package.json` requires Node >=22.13.0/npm >=10; Docker pins the Node 22 Alpine major. Local verification used Node 26.15.1/npm 11.4.2, so runtime version and supported minimum are different. Native Argon2 requires compatible build tooling. No external documentation platform is required.

### dependencies

| Package | Locked version | Purpose |
|---|---|---|
| @aws-sdk/client-s3 | 3.1200.0 | Server-side private S3 object operations |
| @hookform/resolvers | 7.1.2 | Schema/form integration |
| @radix-ui/react-accordion | 1.3.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-alert-dialog | 1.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-aspect-ratio | 1.2.0 | Accessible UI interaction primitive dependency |
| @radix-ui/react-avatar | 1.3.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-checkbox | 1.4.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-collapsible | 1.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-context-menu | 2.4.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-dialog | 1.3.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-dropdown-menu | 2.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-hover-card | 1.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-label | 2.1.17 | Accessible UI interaction primitive dependency |
| @radix-ui/react-menubar | 1.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-navigation-menu | 1.4.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-popover | 1.3.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-progress | 1.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-radio-group | 1.5.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-scroll-area | 1.4.0 | Accessible UI interaction primitive dependency |
| @radix-ui/react-select | 2.4.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-separator | 1.2.0 | Accessible UI interaction primitive dependency |
| @radix-ui/react-slider | 1.6.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-slot | 1.5.0 | Accessible UI interaction primitive dependency |
| @radix-ui/react-switch | 1.4.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-tabs | 1.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-toast | 1.3.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-toggle | 1.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-toggle-group | 1.2.1 | Accessible UI interaction primitive dependency |
| @radix-ui/react-tooltip | 1.4.1 | Accessible UI interaction primitive dependency |
| @types/nodemailer | 8.0.2 | Development/static TypeScript declarations |
| @types/pg | 8.23.1 | Development/static TypeScript declarations |
| argon2 | 0.45.3 | Password hashing/verification native module |
| class-variance-authority | 0.7.1 | Variant class composition |
| clsx | 2.1.1 | Conditional classes |
| cmdk | 1.1.1 | Command UI |
| date-fns | 4.1.0 | Date formatting |
| embla-carousel-react | 8.6.0 | Carousel UI dependency |
| input-otp | 1.5.0 | OTP input UI |
| jose | 6.3.1 | JWT signing and verification |
| lucide-react | 1.98.0 | UI icons |
| next | 16.5.3 | App Router, server rendering, route handlers and standalone build |
| next-themes | 0.4.6 | Theme selection |
| node-cron | 4.7.0 | Local cleanup schedule |
| nodemailer | 11.4.1 | SMTP confirmation/recovery/welcome delivery |
| pdfjs-dist | 6.5.438 | PDF document renderer/worker |
| pg | 8.23.1 | Parameterized PostgreSQL client/pooling |
| react | 19.3.1 | Component rendering and state |
| react-day-picker | 10.0.2 | Date picker |
| react-dom | 19.3.1 | React DOM renderer |
| react-hook-form | 7.94.0 | Form state |
| react-is | 19.3.1 | React element type compatibility |
| react-resizable-panels | 4.28.2 | Resizable panel UI |
| recharts | 3.11.1 | Charts |
| sharp | 0.35.6 | Server image processing |
| sonner | 2.0.8 | Toast notifications |
| tailwind-merge | 3.7.3 | Tailwind class conflict merge |
| vaul | 1.1.2 | Drawer interactions |
| web-vitals | 6.2.3 | LCP/INP/CLS/TTFB measurement producer |
| zod | 4.6.7 | Runtime input schemas |

### devDependencies

| Package | Locked version | Purpose |
|---|---|---|
| @jest/globals | 30.4.1 | Jest execution, transforms or reporting |
| @next/eslint-plugin-next | 16.5.3 | Framework ESLint rules |
| @playwright/test | 1.66.1 | Browser runner and assertions |
| @tailwindcss/postcss | 4.3.5 | Tailwind PostCSS integration |
| @testing-library/dom | 10.4.2 | DOM/component testing utilities |
| @testing-library/jest-dom | 6.9.1 | DOM/component testing utilities |
| @testing-library/react | 16.3.3 | DOM/component testing utilities |
| @testing-library/user-event | 14.6.15 | DOM/component testing utilities |
| @types/jest | 30.0.0 | Jest execution, transforms or reporting |
| @types/node | 22.20.8 | Development/static TypeScript declarations |
| @types/react | 19.3.4 | Development/static TypeScript declarations |
| @types/react-dom | 19.3.0 | Development/static TypeScript declarations |
| babel-jest | 30.4.1 | Jest execution, transforms or reporting |
| eslint | 10.17.0 | Static lint checks |
| eslint-plugin-react-hooks | 7.1.1 | Hook usage lint rules |
| jest | 30.4.2 | Jest execution, transforms or reporting |
| jest-environment-jsdom | 30.4.1 | Jest execution, transforms or reporting |
| jest-html-reporters | 3.1.7 | Jest execution, transforms or reporting |
| jest-junit | 17.0.0 | Jest execution, transforms or reporting |
| jest-mock-extended | 4.0.2 | Jest execution, transforms or reporting |
| postcss | 8.5.35 | CSS build processing |
| tailwindcss | 4.3.5 | Utility styles |
| ts-jest | 29.4.16 | Jest execution, transforms or reporting |
| tw-animate-css | 1.5.0 | Animation styles |
| typescript | 5.9.3 | Static typecheck and test transforms |
| typescript-eslint | 8.79.0 | TypeScript ESLint support |

A listed UI dependency may support generated compatibility components rather than every application workflow; no unused-code deletion is inferred. Direct SQL was retained for explicit transactions/constraints and inspectable plans. Argon2id, signed JWTs plus persisted session digests, private backend access and role-specific SQL match the current requirements; they do not establish a security certification. Database service roles constrain services; they are not per-student identities. The single application keeps state transitions transactional without adding unverified distributed requirements.
