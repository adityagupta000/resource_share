# CampusConnect — Production Deployment Guide

Self-hosted college management system — no cloud dependencies for auth.

[![Docker](https://img.shields.io/badge/Docker-Ready-blue)](https://www.docker.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-blue)](https://www.postgresql.org/)
[![Node.js](https://img.shields.io/badge/Node.js-22-green)](https://nodejs.org/)

---

## Prerequisites

| Requirement    | Version                                         |
| -------------- | ----------------------------------------------- |
| Docker Engine  | 24+                                             |
| Docker Compose | v2.x (plugin, not standalone)                   |
| RAM            | 2 GB minimum, 4 GB recommended                  |
| Disk           | 10 GB minimum                                   |
| OS             | Linux (Ubuntu 22.04+), macOS, Windows with WSL2 |

---

## 1. Clone and Configure

```bash
git clone <repo-url>
cd campus
cp .env.template .env
```

Edit `.env` — every value marked `<change-me>` must be replaced:

```env
# Database
DB_HOST=postgres
DB_PORT=5432
DB_NAME=campusconnect
DB_USER=campusconnect
DB_PASSWORD=<generate: openssl rand -base64 32>

# Auth
JWT_SECRET=<generate: openssl rand -base64 64>
JWT_EXPIRY=30d
SESSION_COOKIE_NAME=campusconnect_session
SESSION_COOKIE_SECURE=true
SESSION_COOKIE_SAMESITE=lax

# Email (required for registration)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your@email.com
SMTP_PASS=your-gmail-app-password
SMTP_FROM="CampusConnect <your@email.com>"
EMAIL_CONFIRMATION_REQUIRED=true

# Supabase Storage (file uploads only — not used for auth)
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key

# Application
APP_URL=https://your-domain.edu
NODE_ENV=production

# Cron
CRON_SECRET=<generate: openssl rand -base64 32>
```

---

## 2. Build and Start

```bash
docker compose build --no-cache
docker compose up -d
```

This starts four containers:

| Container              | Purpose             | Port            |
| ---------------------- | ------------------- | --------------- |
| `campusconnect-db`     | PostgreSQL 17       | 5432 (internal) |
| `campusconnect-app`    | Next.js application | 3000            |
| `campus_cron`          | Cleanup scheduler   | —               |
| `campusconnect-backup` | Daily `pg_dump`     | —               |

Database schema (all 7 init scripts) runs automatically on first start.

---

## 3. Verify Healthy

```bash
docker compose ps
```

Expected output:

```text
campusconnect-db     Up (healthy)
campusconnect-app    Up (healthy)
campus_cron          Up
campusconnect-backup Up
```

Health endpoint:

```bash
curl http://localhost:3000/api/health
# {"status":"ok"}
```

---

## 4. Create Admin User

On first start the database seeds a default admin from `database/init/05_seed_admin.sql`.
To promote an existing user to admin:

```bash
docker compose exec postgres psql -U campusconnect -d campusconnect \
  -c "UPDATE profiles SET role = 'admin' WHERE email = 'your@email.com';"
```

---

## 5. Reverse Proxy (Nginx)

Place the app behind Nginx for HTTPS:

```nginx
server {
    listen 443 ssl;
    server_name campus.your-domain.edu;

    ssl_certificate     /etc/letsencrypt/live/campus.your-domain.edu/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/campus.your-domain.edu/privkey.pem;

    location / {
        proxy_pass         http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection 'upgrade';
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}

server {
    listen 80;
    server_name campus.your-domain.edu;
    return 301 https://$server_name$request_uri;
}
```

---

## 6. Backups

The backup service runs `pg_dump` daily at 03:00 (container time) and stores compressed `.sql.gz` files in `./database/backups/`.

Retention: last 30 backups are kept, older ones are deleted automatically.

Manual backup:

```bash
docker compose exec backup node scripts/backup-service.js --now
```

Restore from backup:

```bash
gunzip -c database/backups/campusconnect_2026-07-23.sql.gz | \
  docker compose exec -T postgres psql -U campusconnect -d campusconnect
```

---

## 7. Updates

```bash
git pull
docker compose build --no-cache
docker compose up -d
```

The Postgres container only runs init scripts on a **fresh** data volume. Existing data is preserved across rebuilds.

---

## 8. Stopping and Removing

Stop without removing data:

```bash
docker compose down
```

Full wipe (removes all data volumes):

```bash
docker compose down -v
```

---

## Common Production Checklist

- [ ] All `<change-me>` values replaced in `.env`
- [ ] `SESSION_COOKIE_SECURE=true` set
- [ ] `NODE_ENV=production` set
- [ ] `APP_URL` set to your actual domain
- [ ] `EMAIL_CONFIRMATION_REQUIRED=true` set
- [ ] Nginx or Caddy reverse proxy with TLS configured
- [ ] `./database/backups/` directory exists and is writable
- [ ] Firewall blocks port 5432 externally (Postgres must not be public)
- [ ] Firewall blocks port 3000 externally (use reverse proxy only)

---

## Troubleshooting

See [TROUBLESHOOTING.md](TROUBLESHOOTING.md) for common issues.

Key commands:

```bash
# View logs
docker compose logs -f campusconnect-app
docker compose logs -f campusconnect-db

# Restart a single service
docker compose restart campusconnect-app

# Connect to database
docker compose exec postgres psql -U campusconnect -d campusconnect
```
