# Getting Started

> Installation and setup guide for CampusConnect

---

## Prerequisites

### For Docker deployment (recommended)

- Docker Engine 24+ (or Docker Desktop on Windows/Mac)
- Docker Compose v2 (`docker compose`, not `docker-compose`)
- 2 GB RAM minimum

### For local development

- **Node.js 22+** (`node --version` should show v22.x.x or higher)
- **npm 10+** (included with Node.js 22)
- **PostgreSQL 17**

> The `argon2` package is a native addon. On Linux install `build-essential python3`. On macOS install Xcode Command Line Tools (`xcode-select --install`). On Windows use WSL2 for development.

---

## Docker Setup (Recommended)

### 1. Clone the repository

```bash
git clone <repo-url>
cd campus
```

### 2. Configure environment

```bash
cp .env.template .env
```

Edit `.env` and set at minimum:

```env
DB_PASSWORD=<generate: openssl rand -base64 32>
JWT_SECRET=<generate: openssl rand -base64 64>
CRON_SECRET=<generate: openssl rand -base64 32>

# First-boot admin account (created automatically on first start)
ADMIN_EMAIL=admin@your-college.edu
ADMIN_PASSWORD=<strong-password>
ADMIN_NAME=Administrator

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your@email.com
SMTP_PASS=your-gmail-app-password
SMTP_FROM="CampusConnect <your@email.com>"

NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

Supabase credentials are for **file storage only** (study material uploads) — not for auth.

### 3. Build and start

```bash
docker compose build --no-cache
docker compose up -d
```

### 4. Verify

```bash
docker compose ps
# Expected: all four containers Up (healthy)

curl http://localhost:3000/api/health
# Expected: {"status":"ok"}
```

App is live at `http://localhost:3000`.

---

## Local Development Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Set up PostgreSQL

Create a database and run the init scripts in order:

```bash
psql -U postgres -c "CREATE DATABASE campusconnect;"
psql -U postgres -d campusconnect < database/init/01_create_schemas.sql
psql -U postgres -d campusconnect < database/init/02_create_auth_schema.sql
psql -U postgres -d campusconnect < database/init/03_initial_schema.sql
psql -U postgres -d campusconnect < database/init/04_lost_and_found.sql
psql -U postgres -d campusconnect < database/init/05_seed_admin.sql
psql -U postgres -d campusconnect < database/init/06_cron_jobs.sql
psql -U postgres -d campusconnect < database/init/07_security_tables.sql
```

### 3. Configure environment

```bash
cp .env.template .env
# Set DB_HOST=localhost and all other required values
```

### 4. Start dev server

```bash
npm run dev
```

App runs at `http://localhost:3000`.

---

## First Login

On first boot, if the database has zero users, the app automatically creates an admin account using `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`. This happens in `instrumentation.ts` before the first request is served — no manual SQL needed.

The admin account is created with:

- Argon2id-hashed password
- Email pre-confirmed (no email verification step)
- `role = 'admin'`

You will see this in the app logs on first start:

```text
[seed] Admin account created: admin@your-college.edu
[seed] Change ADMIN_PASSWORD in .env after first login.
```

On every subsequent boot the check runs in ~1ms and is skipped (user count > 0).

**If you skipped setting `ADMIN_EMAIL`/`ADMIN_PASSWORD`**, sign up normally at `/auth/signup` and then promote via SQL:

```bash
docker compose exec campusconnect-db psql -U campusconnect -d campusconnect \
  -c "UPDATE profiles SET role = 'admin' WHERE email = 'your@email.com';"
```

---

## Database Schema

12 active tables across two schemas:

| Table                | Schema   | Purpose                                     |
| -------------------- | -------- | ------------------------------------------- |
| `users`              | `auth`   | Credentials, confirmation tokens            |
| `sessions`           | `auth`   | Active JWT sessions (30-day sliding window) |
| `profiles`           | `public` | User profiles, roles                        |
| `resources`          | `public` | Study material uploads                      |
| `assignments`        | `public` | Personal assignment tracker                 |
| `lost_items`         | `public` | Lost & found posts                          |
| `claims`             | `public` | Claims on lost items                        |
| `item_messages`      | `public` | Messaging per lost item                     |
| `feedback`           | `public` | Bug reports, feature requests               |
| `ratings`            | `public` | Resource star ratings                       |
| `security_audit_log` | `public` | Auth and CSRF events                        |
| `lost_items_archive` | `public` | Expired item archive                        |

---

## Environment Variables Reference

| Variable                        | Required | Description                               |
| ------------------------------- | -------- | ----------------------------------------- |
| `DB_HOST`                       | Yes      | `postgres` in Docker, `localhost` locally |
| `DB_PORT`                       | Yes      | `5432`                                    |
| `DB_NAME`                       | Yes      | `campusconnect`                           |
| `DB_USER`                       | Yes      | `campusconnect`                           |
| `DB_PASSWORD`                   | Yes      | Strong random password                    |
| `JWT_SECRET`                    | Yes      | 64-char random string                     |
| `JWT_EXPIRY`                    | Yes      | `30d`                                     |
| `SESSION_COOKIE_NAME`           | Yes      | `campusconnect_session`                   |
| `SESSION_COOKIE_SECURE`         | Yes      | `true` in production                      |
| `SESSION_COOKIE_SAMESITE`       | Yes      | `lax`                                     |
| `SMTP_HOST`                     | Yes      | SMTP server hostname                      |
| `SMTP_PORT`                     | Yes      | `587` for TLS                             |
| `SMTP_USER`                     | Yes      | SMTP username                             |
| `SMTP_PASS`                     | Yes      | SMTP password / app password              |
| `SMTP_FROM`                     | Yes      | From address                              |
| `EMAIL_CONFIRMATION_REQUIRED`   | Yes      | `true`                                    |
| `NEXT_PUBLIC_SUPABASE_URL`      | Yes      | Supabase project URL (storage only)       |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes      | Supabase anon key (storage only)          |
| `APP_URL`                       | Yes      | Full URL of your deployment               |
| `ADMIN_EMAIL`                   | No       | Admin email for first-boot seed           |
| `ADMIN_PASSWORD`                | No       | Admin password for first-boot seed        |
| `ADMIN_NAME`                    | No       | Admin display name for seed account       |
| `CRON_SECRET`                   | Yes      | Random secret for cron endpoint           |
| `NODE_ENV`                      | Yes      | `production`                              |

---

## Next Steps

- [Architecture](ARCHITECTURE.md) — how the system is structured
- [API Documentation](API_DOCUMENTATION.md) — all API endpoints
- [Security](SECURITY.md) — security implementation details
- [Docker Guide](DOCKER_GUIDE.md) — detailed Docker commands
- [Deployment Guide](../README_DEPLOYMENT.md) — production deployment with HTTPS
