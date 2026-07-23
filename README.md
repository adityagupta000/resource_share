# CampusConnect

> A self-hosted college resource management platform built with Next.js 16, React 18, and PostgreSQL 17

[![Next.js](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-18-blue)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue)](https://www.typescriptlang.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-blue)](https://www.postgresql.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22-green)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/Docker-Ready-blue)](https://www.docker.com/)

CampusConnect is a production-ready, on-premises platform for educational institutions to manage study materials, assignments, lost & found items, and student feedback. Fully self-hosted with no cloud auth dependencies.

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
- **High Performance** — Aggressive caching, 35+ database indexes, GIN full-text search
- **Automated Backups** — Daily PostgreSQL backups with 30-day retention

---

## Quick Start

### Prerequisites

- **Docker** and **Docker Compose** (recommended)
- Or: **Node.js 22+**, **npm 10+**, **PostgreSQL 17**

### Run with Docker (recommended)

```bash
git clone <repo-url>
cd campus
cp .env.example .env
# Edit .env with your values
docker compose up -d
```

App is live at http://localhost:3000

### Run locally (development)

```bash
npm install
# Ensure PostgreSQL is running and run database/init/ scripts 01–07 in order
npm run dev
```

---

## Architecture

```
┌──────────────────────────────────────────────────┐
│                Docker Compose Stack              │
│                                                  │
│  ┌──────────────────┐   ┌──────────────────────┐ │
│  │  Next.js App     │   │   PostgreSQL 17       │ │
│  │  (port 3000)     │◄─►│   (port 5432)        │ │
│  └──────────────────┘   └──────────────────────┘ │
│  ┌──────────────────┐   ┌──────────────────────┐ │
│  │  Cron Service    │   │   Backup Service      │ │
│  │  (cleanup tasks) │   │   (daily pg_dump)    │ │
│  └──────────────────┘   └──────────────────────┘ │
└──────────────────────────────────────────────────┘
```

- **Frontend**: Next.js 16 App Router, React 18, Tailwind CSS v4, shadcn/ui
- **Backend**: Next.js API Routes, PostgreSQL 17 via `pg` driver (direct queries, no ORM)
- **Auth**: Self-hosted JWT sessions + Argon2id password hashing — no Supabase Auth
- **Storage**: Supabase Storage for file uploads
- **Database**: PostgreSQL 17 with RLS policies, 35+ indexes, GIN full-text search

---

## Database Schema

| Table                       | Purpose                                        |
| --------------------------- | ---------------------------------------------- |
| `auth.users`                | User credentials and confirmation tokens       |
| `auth.sessions`             | Active JWT sessions with 30-day sliding window |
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

---

## Security

- **Argon2id** password hashing (m=64 MiB, t=3 iterations, p=4 parallelism)
- **JWT** sessions stored server-side in httpOnly cookies with 30-day sliding expiry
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
| `campusconnect-app`    | `campusconnect:latest` (node:22-alpine) | Next.js web application |
| `campusconnect-db`     | `postgres:17-alpine`                    | PostgreSQL database     |
| `campus_cron`          | `campus-cron` (node:22-alpine)          | Scheduled cleanup tasks |
| `campusconnect-backup` | `campus-backup` (node:22-alpine)        | Daily `pg_dump` backups |

---

## Environment Variables

Key variables required in `.env`:

```env
# Database
DB_HOST=postgres
DB_PORT=5432
DB_NAME=campusconnect
DB_USER=campusconnect
DB_PASSWORD=<strong-password>

# Auth
JWT_SECRET=<64-char-random-string>
JWT_EXPIRY=30d
SESSION_COOKIE_NAME=campusconnect_session
SESSION_COOKIE_SECURE=true
SESSION_COOKIE_SAMESITE=lax

# Email
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your@email.com
SMTP_PASS=your-app-password
SMTP_FROM="CampusConnect <your@email.com>"
EMAIL_CONFIRMATION_REQUIRED=true

# Supabase Storage (file uploads only — no Supabase Auth)
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key

# Cron
CRON_SECRET=<random-secret>
```

See `.env.template` for the full production reference.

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
| [Deployment](README_DEPLOYMENT.md)             | Production deployment guide     |
| [Troubleshooting](TROUBLESHOOTING.md)          | Common issues and fixes         |

