# Troubleshooting Guide

## Common Issues and Solutions

### 1. "POST /auth/login 405 Method Not Allowed"

**Cause:** Cached JavaScript bundle from before route fixes.

**Solution:**

```bash
# Hard refresh browser
# Windows: Ctrl + Shift + R
# Mac: Cmd + Shift + R

# Or rebuild the Docker image
docker compose down
docker compose build --no-cache campusconnect-app
docker compose up -d
```

---

### 2. "relation 'public.profiles' does not exist"

**Cause:** Database init scripts didn't run (volume wasn't empty on first start).

**Solution:**

```bash
# Wipe volume and let init scripts run fresh
docker compose down -v
docker compose up -d
```

Verify tables exist after restart:

```bash
docker exec campusconnect-db psql -U campusconnect -d campusconnect -c "\dt"
```

---

### 3. Email not sending

**Cause:** SMTP not configured or wrong credentials in `.env`.

**Solution:**

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password   # Gmail App Password, not your regular password
SMTP_FROM="CampusConnect <your_email@gmail.com>"
```

For Gmail: Account → Security → 2-Step Verification → App Passwords → generate one for "Mail".

```bash
docker compose restart campusconnect-app
docker logs campusconnect-app --tail 50 | grep -i email
```

---

### 4. Database connection failed

**Cause:** DB not ready yet, or wrong credentials in `.env`.

```bash
# Check DB health
docker compose ps

# DB logs
docker logs campusconnect-db --tail 20

# Test connection
docker exec campusconnect-db pg_isready -U campusconnect
```

Make sure `.env` uses `DB_HOST=postgres` (the Docker service name), not `localhost`.

**First-boot race condition:** On a fresh volume Postgres runs all 7 init scripts before it is ready. If `campusconnect-app` fails immediately on first `docker compose up -d`, run it again — the DB will be healthy the second time.

```bash
docker compose up -d   # run a second time if first fails
```

---

### 5. Docker build fails — argon2 compilation error

**Symptom:** Build output contains `node-gyp` errors, missing Python, or ETIMEDOUT downloading Node.js headers.

**Cause:** The `argon2` package is a native C++ addon and needs build tools. All Docker stages must use `node:22-alpine`.

**Check [Dockerfile](Dockerfile) builder stage:**

```dockerfile
FROM node:22-alpine AS builder
RUN apk add --no-cache libc6-compat python3 make g++ && apk upgrade --no-cache
WORKDIR /app
ENV npm_config_nodedir=/usr/local
```

- `python3 make g++` — required for `node-gyp` to compile the native addon
- `node:22-alpine` — bundles official Node.js headers; `node:20-alpine` falls back to `unofficial-builds.nodejs.org` which times out
- `ENV npm_config_nodedir=/usr/local` — tells `node-gyp` where the headers are

The `cron` and `backup` stages use `--ignore-scripts` to skip argon2 compilation (they don't need it):

```dockerfile
RUN npm ci --omit=dev --ignore-scripts
```

---

### 6. Port 3000 already in use

```bash
# Windows
netstat -ano | findstr :3000
taskkill /PID <PID> /F

# Linux/Mac
lsof -ti:3000 | xargs kill -9
```

Or change the port in `docker-compose.yml`: `"3001:3000"` then access at `http://localhost:3001`.

---

### 7. "role 'authenticated' does not exist" on DB init

**Cause:** Old SQL scripts that referenced a Supabase-specific role. This was fixed in [database/init/06_cron_jobs.sql](database/init/06_cron_jobs.sql) — the `GRANT EXECUTE ... TO authenticated` line was removed.

If you see this error with an existing volume, wipe and reinit:

```bash
docker compose down -v
docker compose up -d
```

---

### 8. Container keeps restarting / unhealthy

```bash
# Check status
docker compose ps

# View detailed logs
docker compose logs -f campusconnect-app
docker compose logs -f campusconnect-db

# Health check endpoint
curl http://localhost:3000/api/health
# Expected: {"status":"ok"}
```

---

## Debugging Commands

### Service status

```bash
docker compose ps
docker compose logs -f
docker logs campusconnect-app --tail 100
docker logs campusconnect-db --tail 50
```

### Database inspection

```bash
# Connect
docker exec -it campusconnect-db psql -U campusconnect -d campusconnect

# List tables
\dt

# Check auth tables
\dt auth.*

# Exit
\q
```

### API testing

```bash
# Health check
curl http://localhost:3000/api/health

# Test signup
curl -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"test@test.com","password":"Test123!@#","name":"Test","roll_number":"T001","semester":1,"branch":"CSE"}'

# Test signin
curl -X POST http://localhost:3000/api/auth/signin \
  -H "Content-Type: application/json" \
  -d '{"email":"test@test.com","password":"Test123!@#"}'
```

### Full reset (deletes all data)

```bash
docker compose down -v
docker compose build --no-cache
docker compose up -d
```

---

## Still having issues?

1. Check logs: `docker compose logs -f`
2. Verify environment: `docker compose config`
3. Test components individually:
   - DB: `docker exec campusconnect-db pg_isready -U campusconnect`
   - App: `curl http://localhost:3000/api/health`
4. Report on GitHub with the full error, Docker logs, steps to reproduce, and your OS/Docker version.
