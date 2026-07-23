# Docker Setup

> Step-by-step guide for setting up CampusConnect with Docker

---

## Prerequisites

- Docker Engine 24+ (or Docker Desktop)
- Docker Compose v2 plugin (`docker compose`, not `docker-compose`)
- 2 GB RAM minimum (4 GB recommended)
- 10 GB disk space

---

## Initial Setup

### 1. Copy environment template

```bash
cp .env.template .env
```

Edit `.env` — replace every `<change-me>` value:

```bash
# Generate secrets
openssl rand -base64 32    # for DB_PASSWORD
openssl rand -base64 64    # for JWT_SECRET
openssl rand -base64 32    # for CRON_SECRET
```

### 2. Build and start

```bash
docker compose build --no-cache
docker compose up -d
```

### 3. Verify healthy

```bash
docker compose ps
# All four containers should show Up (healthy) or Up

curl http://localhost:3000/api/health
# Expected: {"status":"ok"}
```

---

## Services Started

| Container              | Purpose             | Port            |
| ---------------------- | ------------------- | --------------- |
| `campusconnect-db`     | PostgreSQL 17       | 5432 (internal) |
| `campusconnect-app`    | Next.js application | 3000            |
| `campus_cron`          | Cleanup scheduler   | —               |
| `campusconnect-backup` | Daily pg_dump       | —               |

Database init scripts (`database/init/01_*` through `07_*`) run automatically on first start from a fresh volume.

---

## Development Setup (without Docker)

Requires Node.js 22+ and PostgreSQL 17.

```bash
npm install
# Run database/init/ scripts 01–07 against your local Postgres instance
npm run dev
```

App runs at `http://localhost:3000`.

> Note: The `argon2` package requires `python3`, `make`, and `g++` to compile on your local machine. On macOS install Xcode Command Line Tools; on Linux install `build-essential python3`.

---

## After First Boot

On the very first `docker compose up -d` with a fresh volume, Postgres runs all 7 SQL init scripts before its healthcheck passes. If `campusconnect-app` starts before the DB is ready and crashes, run again:

```bash
docker compose up -d
```

The second run will succeed because the DB volume already exists and Postgres starts instantly.

---

## Rebuilding After Changes

```bash
git pull
docker compose build --no-cache
docker compose up -d
```

Data volumes persist across rebuilds — Postgres init scripts only run on a fresh volume.

---

## Stopping

```bash
# Stop, keep data
docker compose down

# Stop, delete all data volumes (full reset)
docker compose down -v
```

---

## Related

- [Docker Guide](DOCKER_GUIDE.md) — full command reference
- [Deployment Guide](../README_DEPLOYMENT.md) — production deployment with HTTPS
- [Troubleshooting](../TROUBLESHOOTING.md) — common Docker issues
