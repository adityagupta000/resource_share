# Docker Guide - Complete Reference

## Overview

One `docker-compose.yml` manages everything:

- **campusconnect-app**: Next.js application (port 3000)
- **cron**: Automatic cleanup service (background)

---

## Quick Start

### Start Everything

```bash
# Start all services (App + Cron)
npm run docker:up

# Or use docker-compose directly
docker-compose up -d
```

### Check Status

```bash
# List all services
npm run docker:ps

# Check individual containers
docker ps
```

### View Logs

```bash
# All services
npm run docker:logs

# Just cron
npm run cron:logs
```

### Stop Everything

```bash
npm run docker:down
```

---

## Available Commands

| Command               | Description         |
| --------------------- | ------------------- |
| `npm run docker:up`   | Start all services  |
| `npm run docker:down` | Stop all services   |
| `npm run docker:logs` | View all logs       |
| `npm run docker:ps`   | Show service status |
| `npm run cron:logs`   | View cron logs only |

---

## Services

### 1. campusconnect-app (Next.js App)

**Dockerfile:** `Dockerfile`

**Port:** 3000

**Purpose:** Main application server

**Commands:**

```bash
# Start only app
docker-compose up -d campusconnect-app

# View logs
docker logs campusconnect-app -f

# Restart
docker-compose restart campusconnect-app
```

### 2. cron (Automatic Cleanup)

**Dockerfile:** `Dockerfile` (target: `cron`)

**Purpose:** Cleans up expired Lost & Found items daily at 2 AM UTC

**Commands:**

```bash
# Start only cron
docker-compose up -d cron

# View logs
npm run cron:logs

# Restart
docker-compose restart cron
```

**What it does:**

- ✅ Runs at 2 AM UTC daily
- ✅ Runs on startup
- ✅ Auto-expires items after 7 days
- ✅ Auto-expires claimed items after 24 hours
- ✅ Archives to `lost_items_archive` table

---

## Complete Workflow

### Daily Development

```bash
# 1. Start Supabase
npx supabase start

# 2. Start Docker services
npm run docker:up

# 3. Start dev server (if not using Docker app)
npm run dev

# Access: http://localhost:3000
```

### Check Everything is Working

```bash
# Check services
npm run docker:ps

# View logs
npm run docker:logs

# Test cron
docker logs campus_cron --tail 10
```

### Stop Everything

```bash
# Stop Docker services
npm run docker:down

# Stop Supabase
npx supabase stop
```

---

## Dockerfile Structure

### Unified Multi-Stage Dockerfile

The project uses a single `Dockerfile` with multiple build targets:

**Main App (target: runner - default)**

```dockerfile
FROM node:20-alpine AS runner
# Next.js application
# Port 3000
```

**Cron Service (target: cron)**

```dockerfile
FROM node:20-alpine AS cron
# Node.js cron script
# Runs scripts/cron-service.js
```

Both services are built from the same Dockerfile using different targets, keeping the codebase cleaner and dependencies more consistent.

---

## Automatic Cleanup Details

### How It Works

```
1. Item Created
   └─> expires_at = created_at + 7 days

2. Item Claimed
   └─> expires_at = NOW() + 24 hours

3. Daily at 2 AM UTC
   └─> cron-service.js runs
       └─> archive_expired_items()
           └─> Moves to lost_items_archive
```

### Verification

```bash
# Check cron is running
docker ps | grep campus_cron

# View recent logs
docker logs campus_cron --tail 20

# Manually trigger cleanup (testing)
docker exec -i supabase_db_campus psql -U postgres -d postgres -c "SELECT archive_expired_items();"
```

### Expected Logs

```
[timestamp] Cron service starting...
[timestamp] Cron service running. Scheduled for 2 AM UTC daily.
[timestamp] Cleanup completed successfully
[timestamp] Result: {"archived_count": 0}
```

---

## Troubleshooting

### Services won't start?

```bash
# Rebuild images
docker-compose build

# Start fresh
docker-compose up -d --force-recreate
```

### App not accessible?

```bash
# Check port binding
docker-compose ps

# Check logs for errors
docker logs campusconnect-app --tail 50
```

### Cron not working?

```bash
# Check it's running
docker ps | grep campus_cron

# View logs for errors
npm run cron:logs

# Manually test cleanup
docker exec -i supabase_db_campus psql -U postgres -d postgres -c "SELECT archive_expired_items();"
```

### Network issues?

```bash
# Check networks
docker network ls

# Verify Supabase network
docker network inspect supabase_network_campus
```

### Clean rebuild everything

```bash
# Stop and remove everything
docker-compose down -v

# Rebuild from scratch
docker-compose build --no-cache

# Start fresh
docker-compose up -d
```

---

## Production Deployment

### Environment Variables

Required in `.env` or `.env.local`:

```bash
NEXT_PUBLIC_SUPABASE_URL=your-supabase-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_INTERNAL_URL=http://supabase_kong_campus:8000
```

### Resource Limits

The app service has resource limits configured:

```yaml
deploy:
  resources:
    limits:
      cpus: "2"
      memory: 2G
```

Adjust based on your needs.

### Health Checks

The app has automatic health checks:

```yaml
healthcheck:
  test: ["CMD", "curl", "-f", "http://localhost:3000/api/health"]
  interval: 30s
```

---

## Monitoring

### View All Logs

```bash
# Real-time all services
docker-compose logs -f

# Last 100 lines
docker-compose logs --tail=100

# Specific service
docker logs campusconnect-app -f
docker logs campus_cron -f
```

### Resource Usage

```bash
# CPU and memory usage
docker stats

# Disk usage
docker system df
```

### Service Health

```bash
# Check status
docker-compose ps

# Check app health
curl http://localhost:3000/api/health

# Check cron health
docker inspect campus_cron --format='{{.State.Health.Status}}'
```

---

## File Structure

```
campus/
├── docker-compose.yml          ← Main config (all services)
├── Dockerfile                  ← Multi-stage: app + cron targets
├── Dockerfile.dev              ← Development (optional)
├── .dockerignore              ← Ignore patterns
├── scripts/
│   └── cron-service.js        ← Cron logic
└── docs/
    ├── DOCKER_GUIDE.md        ← This file
    └── LOST_AND_FOUND.md      ← System details
```

---

## Advanced Usage

### Build specific service

```bash
docker-compose build campusconnect-app
docker-compose build cron
```

### Scale services (if needed)

```bash
# Not typically needed for this app
docker-compose up -d --scale campusconnect-app=2
```

### Execute commands in containers

```bash
# Shell into app
docker-compose exec campusconnect-app sh

# Shell into cron
docker-compose exec cron sh

# Run one-off command
docker-compose exec campusconnect-app npm run build
```

### View container details

```bash
# Inspect configuration
docker-compose config

# Inspect running container
docker inspect campusconnect-app
docker inspect campus_cron
```

---

## Summary

✅ **One docker-compose.yml for everything**
✅ **Simple commands: `npm run docker:up` / `docker:down`**
✅ **Automatic cleanup runs daily at 2 AM UTC**
✅ **Two services, one Dockerfile (multi-stage), one compose file**

**For more details on the Lost & Found system, see [LOST_AND_FOUND.md](LOST_AND_FOUND.md)**

---

## Quick Reference

```bash
# Start
npm run docker:up

# Stop
npm run docker:down

# Logs
npm run docker:logs
npm run cron:logs

# Status
npm run docker:ps

# Rebuild
docker-compose build
docker-compose up -d
```

**That's it!** Everything is managed through one docker-compose.yml file. 🎉
