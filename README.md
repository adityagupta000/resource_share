# CampusConnect

> A self-hosted college resource management platform built with Next.js 16, React 19, and PostgreSQL 17

[![Next.js](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-blue)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-blue)](https://www.postgresql.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22.13%2B-green)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/Docker-Ready-blue)](https://www.docker.com/)
[![CI](https://github.com/adityagupta000/resource_share/actions/workflows/ci.yml/badge.svg)](https://github.com/adityagupta000/resource_share/actions/workflows/ci.yml)

CampusConnect is a on-premises platform for educational institutions to manage study materials, assignments, lost & found items, and student feedback. Fully self-hosted with no cloud auth dependencies.

---

## Key Features

- **Resource Sharing** — Upload and browse study materials (notes, past papers, assignments, books)
- **Assignment Tracker** — Personal task management with priorities and due dates
- **Lost & Found** — Post lost/found items with claims and messaging thread
- **Feedback System** — Bug reports, feature requests, general feedback
- **Profile Management** — User profiles with role-based access (student, moderator, admin)
- **Resource Ratings** — 1-5 star ratings with duplicate prevention
- **Self-Hosted Auth** — Argon2id password hashing, JWT sessions, CSRF protection, input sanitization
- **Dark Mode** — System-aware theme with manual toggle
- **Search** — PostgreSQL full-text search; reads query PostgreSQL directly
- **Paired Recovery Backups** — Snapshot-consistent PostgreSQL and private-object archives with checksums and encrypted off-repository retention

---

## Quick Start

### Prerequisites

- **Docker** and **Docker Compose** (recommended)
- Or: **Node.js 22.13+**, **npm 10+**, **PostgreSQL 17**

### Run with Docker (recommended)

```bash
git clone <repo-url>
cd resource_share
bash setup.sh
# Set ADMIN_EMAIL and ADMIN_PASSWORD in the generated .env before provisioning.
docker compose -f compose.yaml run --rm admin-provisioner
```

If `.env` does not exist, setup generates unique database-role passwords and a
valid JWT secret into it without printing them. Existing `.env` files are never
overwritten. Keep `.env` private; it is excluded from Git and Docker build
contexts.

The app is available at http://localhost:3000. Mailpit's local inbox is at
http://localhost:8025. Provision the first administrator before allowing student
signup. The operator command is safe to repeat and refuses to promote a student.
On Windows, run `setup.bat` instead of `bash setup.sh`.

### Release checks

```bash
npm ci
npm audit --audit-level=low
npm run lint
npm run typecheck
npm run test:ci
npm run test:auth-runtime
npm run build
docker compose -f compose.yaml config --quiet
```

Create a paired backup from the project root. The command pauses the running
app and cleanup worker, writes the direct PostgreSQL snapshot, private-file
archive, and SHA-256 manifest to the Compose `backups` volume, then resumes
whichever services were running—even when backup creation fails:

```bash
COMPOSE_PROJECT_NAME=campusconnect bash scripts/manual-backup.sh
```

The Compose command is a local, on-demand backup. It does not copy files
off-host. The prepared GitHub Actions workflows provide daily hosted cleanup
and encrypted backups to a private Google Drive folder; they remain pending
until configured and published on the repository's default branch. The hosted
backup uses a PostgreSQL exported snapshot and only the private objects
referenced by that same snapshot. A concurrent deletion that makes an object
unavailable causes that backup to fail rather than publish an incomplete pair.
See [disaster recovery](docs/DISASTER_RECOVERY.md) for retention, encryption,
and recovery-key handling.

Restore only into a new, empty Compose project with its own environment file.
The script refuses a project that already has containers, volumes, or a network:

```bash
scripts/restore-backup.sh \
  /path/to/backup_<id>.manifest.json \
  cc-restore-2026-11-27 \
  /path/to/restore.env
docker compose --env-file /path/to/restore.env \
  --project-name cc-restore-2026-11-27 -f compose.yaml up -d app cron
```

The Compose cleanup worker runs item archival and private-file cleanup daily at
02:00 UTC. The prepared hosted cleanup workflow runs around 02:17 UTC after
publication and configuration. pg_cron does not schedule a second lost-item
archival job.

### Run locally (development)

```bash
npm ci
# Start PostgreSQL 17 and configure .env.local with DB_HOST=localhost and secrets.
# Apply database/init/ scripts in numeric order to a fresh database.
npm run dev
```

---

## Architecture

```
┌──────────────────────────────────────────────────┐
│                Docker Compose Stack              │
│                                                  │
│  ┌──────────────────┐   ┌──────────────────────┐ │
│  │  Next.js App     │   │   PostgreSQL 17      │ │
│  │  (port 3000)     │◄─►│   (internal only)    │ │
│  └──────────────────┘   └──────────────────────┘ │
│  ┌──────────────────┐   ┌──────────────────────┐ │
│  │  Cron Service    │   │   Backup Service     │ │
│  │  (cleanup tasks) │   │ (on-demand paired)   │ │
│  └──────────────────┘   └──────────────────────┘ │
└──────────────────────────────────────────────────┘
```

- **Frontend**: Next.js 16 App Router, React 19, Tailwind CSS v4, shadcn/ui
- **Backend**: Next.js API Routes, PostgreSQL 17 via `pg` driver (direct queries, no ORM)
- **Auth**: Self-hosted JWT sessions + Argon2id password hashing — no Supabase Auth
- **Storage**: Private local-filesystem or S3-compatible uploads served through authenticated API routes
- **Database**: PostgreSQL 17 with row-level security, indexes, and full-text search

The Compose stack uses persistent `postgres_data` and `private_uploads` volumes.
The cleanup worker and app use an `unless-stopped` restart policy; the backup
worker and first-admin provisioner are one-shot operations.

---

## Database Schema

| Table                       | Purpose                                        |
| --------------------------- | ---------------------------------------------- |
| `auth.users`                | User credentials and confirmation tokens       |
| `auth.sessions`             | Revocable sessions with fixed expiry (30-day default) |
| `public.profiles`           | User profile data and roles                    |
| `public.resources`          | Study material uploads                         |
| `public.assignments`        | Personal assignment tracker entries            |
| `public.lost_items`         | Lost & found posts                             |
| `public.claims`             | Claims submitted on lost items                 |
| `public.item_messages`      | Messaging thread per lost item                 |
| `public.feedback`           | User feedback submissions                      |
| `public.ratings`            | Resource star ratings                          |
| `public.security_audit_log` | Auth and CSRF security event log               |
| `public.lost_items_archive` | Expired item archive (DB-internal)             |
| `public.file_assets`        | Private upload metadata and access state       |

---

## Security

- **Argon2id** password hashing (m=64 MiB, t=3 iterations, p=4 parallelism)
- **JWT** sessions stored server-side in httpOnly cookies; `JWT_EXPIRY` defaults to 30 days and requests do not extend expiry
- **CSRF** double-submit cookie protection on all mutating endpoints
- **Rate limiting** on authentication endpoints (sign-in, sign-up, password reset)
- **Input sanitization** and Zod schema validation on all API routes
- **PostgreSQL RLS** policies on all user-data tables
- **Security audit log** — login success/failure and CSRF violations persisted
- **Email confirmation** required before first login

---

## Docker Services

| Service                | Image                                   | Purpose                 |
| ---------------------- | --------------------------------------- | ----------------------- |
| `app`     | `campusconnect:latest` (node:22-alpine) | Next.js web application |
| `db`      | `postgres:17-alpine`                    | PostgreSQL database     |
| `cron`    | Multi-stage `Dockerfile` target         | Scheduled cleanup tasks |
| `backup`  | Multi-stage `Dockerfile` target         | On-demand paired recovery backup |
| `admin-provisioner` | `campusconnect:latest` | One-shot first-admin provisioning |
| `mailpit` | `axllent/mailpit`                       | Local development email sink |

---

## Environment Variables

Key variables required in `.env`:

```env
# Database and session secrets
DB_PASSWORD=<unique-database-password>
DB_APP_PASSWORD=<unique-app-database-password>
DB_CRON_PASSWORD=<unique-cron-database-password>
DB_BACKUP_PASSWORD=<unique-backup-database-password>
JWT_SECRET=<unique-random-secret>

# One-time operator credentials; used only by admin-provisioner
ADMIN_EMAIL=<administrator-email>
ADMIN_PASSWORD=<unique-initial-admin-password>
```

See [.env.template](.env.template) for local Compose settings. For a hosted
single-instance deployment, set `APP_URL` to the canonical HTTPS origin,
`SESSION_COOKIE_SECURE=true`, and `EMAIL_CONFIRMATION_REQUIRED=true`. Configure
a working SMTP provider (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and
a verified `SMTP_FROM` sender). Remote SMTP uses STARTTLS except on port 465,
which uses direct TLS; certificate verification remains enabled. Keep PostgreSQL and uploads on persistent
storage and back up both together. Configure the trusted reverse proxy to
set `Host` to the canonical host and `X-Forwarded-Proto` to the verified
external scheme, and to overwrite/sanitize `X-CampusConnect-Client-IP` with the
verified client address. Strip client-supplied forwarded headers. Do not expose
the app directly to untrusted clients.

Run hosted Compose services without starting Mailpit:

```bash
docker compose -f compose.yaml up -d --build db
docker compose -f compose.yaml run --rm admin-provisioner
docker compose -f compose.yaml up -d --build app cron
```

Mailpit remains available in the default local stack; the web app no longer
depends on its health or startup. Provision the first administrator before
starting the app or exposing the proxy to students. This deployment guide
supports the bundled private-network PostgreSQL service. External TLS database
deployments are not supported by this Compose configuration because the worker,
backup, and operator connections do not share a verified TLS configuration.

### Deployment proxy quota identity

Anonymous auth and signup quotas use `x-campusconnect-client-ip`. The edge or
reverse proxy must overwrite this header with the verified client IP and remove
any client-supplied copy. Do not use `User-Agent` or an untrusted forwarded chain
as quota identity.

---

## Documentation

| Document                                       | Description                     |
| ---------------------------------------------- | ------------------------------- |
| [Getting Started](docs/GETTING_STARTED.md)     | Local development setup         |
| [Architecture](docs/ARCHITECTURE.md)           | System design and data flow     |
| [API Documentation](docs/API_DOCUMENTATION.md) | All API endpoints               |
| [Features](docs/FEATURES.md)                   | Feature descriptions            |
| [Security](docs/SECURITY.md)                   | Security implementation details |
| [Docker Guide](docs/DOCKER_GUIDE.md)           | Docker setup and management     |
| [Docker Setup](docs/DOCKER_SETUP.md)           | Compose setup and configuration |
| [Testing](docs/TESTING_FRAMEWORK.md)            | Current test commands and scope |
