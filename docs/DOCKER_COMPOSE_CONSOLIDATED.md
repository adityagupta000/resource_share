# Docker Compose — Consolidated Setup

CampusConnect uses **one `docker-compose.yml`** that manages all four services: database, application, cron, and backup.

---

## Services at a Glance

```yaml
services:
  postgres: # campusconnect-db  — PostgreSQL 17
  campusconnect-app: # Next.js           — node:22-alpine runner stage
  cron: # campus_cron       — node:22-alpine cron stage
  backup: # campusconnect-backup — node:22-alpine backup stage
```

All four services are declared in a single file. One command starts everything:

```bash
docker compose up -d
```

---

## Multi-Stage Dockerfile

The same `Dockerfile` is used for three of the four services, each targeting a different stage:

| Service                | Dockerfile stage | `--ignore-scripts` | Build tools                   |
| ---------------------- | ---------------- | ------------------ | ----------------------------- |
| `campusconnect-app`    | `runner`         | No                 | No (inherited from `builder`) |
| `campus_cron`          | `cron`           | Yes                | No                            |
| `campusconnect-backup` | `backup`         | Yes                | No                            |

The `builder` stage installs `python3 make g++` to compile the `argon2` native addon. The `runner` stage copies the compiled `.node` binary via Next.js standalone output. The `cron` and `backup` stages use `--ignore-scripts` to skip native compilation entirely.

---

## Key Commands

```bash
# Start all services
docker compose up -d

# Rebuild all images
docker compose build --no-cache

# View all logs
docker compose logs -f

# Stop (keep data)
docker compose down

# Full reset (delete data)
docker compose down -v

# Status
docker compose ps
```

---

## Service Dependencies

```text
campusconnect-db (healthcheck: pg_isready)
    ^ depends_on (service_healthy)
campusconnect-app
    ^ same network
campus_cron
campusconnect-backup
```

The app waits for the database healthcheck before starting.

---

## Previous State

This project previously had multiple Compose files (`docker-compose.yml`, `docker-compose.cron.yml`, `docker-compose.override.yml`). These were consolidated into a single file. The `docker-compose.cron.yml` and override files no longer exist.

---

## Related

- [Docker Guide](DOCKER_GUIDE.md) — full command reference and build details
- [Docker Setup](DOCKER_SETUP.md) — initial setup walkthrough
