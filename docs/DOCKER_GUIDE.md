# Docker Guide

> Complete reference for building, running, and managing CampusConnect with Docker

---

## Services

CampusConnect runs four Docker services defined in `docker-compose.yml`:

| Service     | Container name         | Image                                  | Port            | Purpose           |
| ----------- | ---------------------- | -------------------------------------- | --------------- | ----------------- |
| Database    | `campusconnect-db`     | `postgres:17-alpine`                   | 5432 (internal) | PostgreSQL 17     |
| Application | `campusconnect-app`    | `node:22-alpine` (multi-stage)         | 3000            | Next.js web app   |
| Cron        | `campus_cron`          | `node:22-alpine`                       | —               | Cleanup scheduler |
| Backup      | `campusconnect-backup` | `node:22-alpine` + `postgresql-client` | —               | Daily `pg_dump`   |

---

## Quick Start

```bash
# Build images and start all services
docker compose up -d --build

# Check status
docker compose ps

# View logs
docker compose logs -f campusconnect-app
```

---

## Build Details

The application uses a **multi-stage Dockerfile**:

### Stage: builder (`node:22-alpine`)

Compiles the Next.js application and the `argon2` native addon.

```dockerfile
FROM node:22-alpine AS builder
RUN apk add --no-cache libc6-compat python3 make g++ && apk upgrade --no-cache
WORKDIR /app
ENV npm_config_nodedir=/usr/local
COPY package.json package-lock.json* ./
RUN npm ci && npm cache clean --force
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
RUN npm run build
```

`python3 make g++` are required for `node-gyp` to compile the argon2 native C++ addon. `node:22-alpine` is required (not 20) because Node.js 22 bundles official headers that `node-gyp` needs — node:20 falls back to `unofficial-builds.nodejs.org` which times out in Docker build environments.

### Stage: runner (`node:22-alpine`)

Lean production image. Next.js standalone output + the compiled argon2 `.node` binary are copied in automatically by the Next.js file tracer. No build tools installed.

### Stages: cron and backup

Use `npm ci --omit=dev --ignore-scripts` — `--ignore-scripts` skips argon2 native compilation since these services don't use password hashing.

---

## Common Commands

### Start and stop

```bash
# Start all services (detached)
docker compose up -d

# Stop (preserve data volumes)
docker compose down

# Full wipe (deletes all data)
docker compose down -v
```

### Build

```bash
# Build all images
docker compose build

# Force clean rebuild (no cache)
docker compose build --no-cache

# Build a single service
docker compose build campusconnect-app
```

### Logs

```bash
# Follow all logs
docker compose logs -f

# Single service
docker compose logs -f campusconnect-app
docker compose logs -f campusconnect-db

# Last 100 lines
docker logs campusconnect-app --tail 100
```

### Status

```bash
docker compose ps
```

Expected healthy state:

```text
campusconnect-db     Up (healthy)
campusconnect-app    Up (healthy)
campus_cron          Up
campusconnect-backup Up
```

---

## Database

### Connect to PostgreSQL

```bash
docker exec -it campusconnect-db psql -U campusconnect -d campusconnect
```

### Run a SQL file

```bash
docker exec -i campusconnect-db psql -U campusconnect -d campusconnect < scripts/verify-db.sql
```

### Clear all data (keep schema)

```bash
docker exec -i campusconnect-db psql -U campusconnect -d campusconnect < scripts/delete-all-data.sql
```

### Healthcheck

The `campusconnect-db` service has a Docker healthcheck using `pg_isready`. The app container waits for `service_healthy` before starting.

On the very first boot (fresh volume), Postgres runs all 7 init scripts before becoming healthy. If the app container fails on first `docker compose up -d`, run it again — the DB will be ready the second time.

---

## Backups

The `campusconnect-backup` service runs `pg_dump` daily at 03:00 and stores files in `./database/backups/` as compressed `.sql.gz`. The last 30 backups are kept.

Manual backup:

```bash
docker compose exec backup node scripts/backup-service.js --now
```

Restore:

```bash
gunzip -c database/backups/campusconnect_2026-07-23.sql.gz | \
  docker compose exec -T postgres psql -U campusconnect -d campusconnect
```

---

## Environment Variables

All configuration comes from `.env`. Copy the template first:

```bash
cp .env.template .env
```

Key variables:

```env
DB_HOST=postgres           # Docker service name — NOT localhost
DB_PORT=5432
DB_NAME=campusconnect
DB_USER=campusconnect
DB_PASSWORD=<change-me>

JWT_SECRET=<64-char-random>
SESSION_COOKIE_SECURE=true

NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key

CRON_SECRET=<random>
NODE_ENV=production
```

---

## Updating

```bash
git pull
docker compose build --no-cache
docker compose up -d
```

The Postgres container only runs init scripts on a **fresh** data volume. Existing data is preserved across rebuilds.

---

## Troubleshooting

See [TROUBLESHOOTING.md](../TROUBLESHOOTING.md) for common issues including:

- argon2 build failures (`python3 make g++` missing, or using `node:20`)
- DB healthcheck race condition on first boot
- Port conflicts
- `role "authenticated" does not exist` (fixed in `database/init/06_cron_jobs.sql`)
