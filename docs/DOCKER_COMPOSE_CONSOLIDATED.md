# Docker Compose Consolidation - Complete Guide

## ✅ What Changed

### Before (2 separate files)

```
docker-compose.yml          ← Main app
docker-compose.cron.yml     ← Cron service (separate)
docker-compose.override.yml ← Override file
```

### After (1 unified file)

```
docker-compose.yml          ← Everything (App + Cron)
```

---

## Benefits of One File

✅ **Simpler**: One command starts everything
✅ **Cleaner**: No need to remember multiple files
✅ **Better**: Services can depend on each other
✅ **Standard**: This is how Docker Compose is meant to be used

---

## How It Works Now

### Structure

```yaml
docker-compose.yml:
  services:
    campusconnect-app: # Main Next.js app
      dockerfile: Dockerfile
      target: runner # default target

    cron: # Cron service
      dockerfile: Dockerfile
      target: cron # cron target
```

Two services, one multi-stage Dockerfile with different targets, **one compose file**!

---

## Commands

### Start Everything

```bash
docker-compose up -d
# or
npm run docker:up
```

This starts:

- ✅ Next.js App (port 3000)
- ✅ Cron Service (background)

### Start Only Cron

```bash
docker-compose up -d cron
# or
npm run cron:start
```

### Start Only App

```bash
docker-compose up -d campusconnect-app
```

### Stop Everything

```bash
docker-compose down
# or
npm run docker:down
```

### View Logs

```bash
# All services
docker-compose logs -f

# Just cron
docker logs campus_cron -f

# Just app
docker logs campusconnect-app -f
```

### Check Status

```bash
docker-compose ps
# or
docker ps
```

---

## Complete Workflow

### Daily Development

```bash
# 1. Start Supabase
npx supabase start

# 2. Start Docker services (App + Cron)
npm run docker:up

# 3. Check everything is running
docker-compose ps

# You're ready! App at http://localhost:3000
```

### Stop Everything

```bash
npm run docker:down
npx supabase stop
```

### Or Use Helper Scripts

```bash
# Start everything
bash start-all.sh

# Stop everything
bash stop-all.sh
```

---

## Updated npm Scripts

```json
{
  "cron:start": "docker-compose up -d cron",
  "cron:stop": "docker-compose stop cron",
  "cron:logs": "docker logs campus_cron -f",
  "cron:status": "docker ps --filter name=campus_cron",
  "docker:up": "docker-compose up -d",
  "docker:down": "docker-compose down",
  "docker:logs": "docker-compose logs -f"
}
```

No more `-f docker-compose.cron.yml` needed!

---

## What About the Dockerfile?

### Now Unified with Multi-Stage Build! (Even Cleaner)

```
Dockerfile         ← Multi-stage build with two targets:
  ├─ runner (default)  ← For Next.js app
  └─ cron              ← For cron service
```

**Why multi-stage in one Dockerfile?**

- Shared base dependencies (both use Node.js)
- Consistent dependency versions
- Single file to maintain
- Cleaner codebase
- Different build targets for different purposes

**One docker-compose.yml references different targets from the same Dockerfile!**

---

## Architecture

```
docker-compose.yml
    │
    ├─ campusconnect-app service
    │  └─ builds from: Dockerfile (target: runner)
    │     └─ runs: Next.js app
    │
    └─ cron service
       └─ builds from: Dockerfile (target: cron)
          └─ runs: Node.js cron script
```

---

## Migration Guide

### Old Way (Don't use anymore)

```bash
docker-compose up -d                          # App
docker-compose -f docker-compose.cron.yml up -d  # Cron
```

### New Way (Use this)

```bash
docker-compose up -d                          # Everything!
```

---

## Files Structure

```
campus/
├── docker-compose.yml        ← SINGLE SOURCE OF TRUTH
├── Dockerfile                ← Multi-stage: runner + cron targets
├── start-all.sh              ← Helper script
├── stop-all.sh               ← Helper script
└── scripts/
    └── cron-service.js       ← Cron code
```

Even cleaner and more organized!

---

## Verification

Check everything is working:

```bash
# 1. Check services are running
docker-compose ps

# Expected output:
NAME                  STATUS
campusconnect-app     Up X minutes
campus_cron           Up X minutes

# 2. Check logs
docker-compose logs --tail=5

# 3. Test the app
curl http://localhost:3000/api/health
```

---

## Troubleshooting

### Services won't start?

```bash
# Rebuild everything
docker-compose build
docker-compose up -d
```

### Only want to rebuild cron?

```bash
docker-compose build cron
docker-compose up -d cron
```

### Check configuration

```bash
# Validate compose file
docker-compose config

# List services
docker-compose ps --services
```

---

## Summary

| Aspect        | Before     | After           |
| ------------- | ---------- | --------------- |
| Compose files | 3          | 1               |
| Dockerfiles   | 2          | 1 (multi-stage) |
| Commands      | Complex    | Simple          |
| Startup       | 2 commands | 1 command       |
| Maintenance   | Confusing  | Clear           |
| Standard      | No         | Yes             |

---

## Key Takeaway

✅ **One `docker-compose.yml` with multiple services using one multi-stage Dockerfile is the cleanest approach!**

This is exactly how Docker Compose and multi-stage builds are designed to work:

- One compose file
- One Dockerfile with multiple build targets
- Multiple services selecting different targets
- Start/stop everything with one command
- Shared dependencies, consistent versions

**Much cleaner!**
