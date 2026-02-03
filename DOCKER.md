# Docker Setup & Deployment Guide

Complete guide to building, running, and deploying CampusConnect with Docker.

## Table of Contents

1. [Quick Start](#quick-start)
2. [Docker Files](#docker-files)
3. [Building Images](#building-images)
4. [Running Containers](#running-containers)
5. [Development Environment](#development-environment)
6. [Production Deployment](#production-deployment)
7. [Troubleshooting](#troubleshooting)
8. [Best Practices](#best-practices)

---

## Quick Start

### Windows (PowerShell)

```powershell
# 1. Setup environment
Copy-Item .env.example .env.local
# Edit .env.local with your Supabase credentials

# 2. Build production image
.\docker.ps1 build

# 3. Start container
.\docker.ps1 start

# 4. Check health
.\docker.ps1 health

# 5. Access application
# http://localhost:3000

# 6. View logs
.\docker.ps1 logs
```

### Linux/macOS

```bash
# 1. Setup environment
cp .env.example .env.local
# Edit .env.local with your Supabase credentials

# 2. Start production
docker-compose up -d

# 3. Check health
curl http://localhost:3000/api/health

# 4. View logs
docker-compose logs -f
```

---

## Docker Files

### Dockerfile (Production)

Multi-stage build optimized for production:

```dockerfile
# Stage 1: Dependencies
FROM node:20-alpine
RUN apk add --no-cache libc6-compat
# Install dependencies

# Stage 2: Builder
FROM node:20-alpine
# Build Next.js application

# Stage 3: Runner (Production)
FROM node:20-alpine
RUN apk add --no-cache curl tini
# Run standalone Next.js server
```

**Features:**

- Node 20 LTS (latest)
- Alpine base (minimal, secure)
- curl for healthchecks
- Tini for proper signal handling
- Multi-stage for small image size

### Dockerfile.dev (Development)

```dockerfile
FROM node:20-alpine

WORKDIR /app

# Install development tools
RUN apk add --no-cache libc6-compat git

# Install all dependencies (including devDependencies)
COPY package.json package-lock.json* ./
RUN npm install

COPY . .

EXPOSE 3000

# Hot reload development server
CMD ["npm", "run", "dev"]
```

**Features:**

- Git support for version control
- All devDependencies installed
- Hot reload with file watching
- Development-optimized

### docker-compose.yml (Production)

```yaml
version: "3.8"

services:
  campusconnect-app:
    build:
      context: .
      dockerfile: Dockerfile
    image: campusconnect:latest
    container_name: campusconnect-app
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
      - NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL}
      - NEXT_PUBLIC_SUPABASE_ANON_KEY=${NEXT_PUBLIC_SUPABASE_ANON_KEY}
    env_file:
      - .env.local
    restart: unless-stopped
    deploy:
      resources:
        limits:
          cpus: "2"
          memory: 2G
        reservations:
          cpus: "1"
          memory: 1G
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3000/api/health"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 40s
    security_opt:
      - no-new-privileges:true
    read_only: true
    tmpfs:
      - /tmp:size=100M
      - /app/.next/cache:size=500M
```

**Features:**

- Resource limits for scalability
- Health checks every 30s
- Security hardening
- Temporary in-memory cache
- Graceful restarts

### docker-compose.dev.yml (Development)

```yaml
version: "3.8"

services:
  campusconnect-dev:
    build:
      context: .
      dockerfile: Dockerfile.dev
    image: campusconnect:dev
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=development
      - WATCHPACK_POLLING=true
      - CHOKIDAR_USEPOLLING=true
    env_file:
      - .env.local
    volumes:
      - .:/app:cached
      - /app/node_modules
      - /app/.next
    stdin_open: true
    tty: true
    command: npm run dev
```

**Features:**

- File watching with polling (Windows)
- Volume mounts for hot reload
- Development-optimized
- Interactive terminal access

---

## Building Images

### Build Production Image

**Option 1: PowerShell Helper**

```powershell
.\docker.ps1 build
```

**Option 2: Docker Compose**

```bash
docker-compose build
```

**Option 3: Docker CLI**

```bash
docker build -t campusconnect:latest .
```

### Build Development Image

```bash
docker-compose -f docker-compose.dev.yml build
```

### Build with BuildKit (Faster)

```bash
DOCKER_BUILDKIT=1 docker build -t campusconnect:latest .
```

---

## Running Containers

### Start Production Container

**Option 1: PowerShell Helper**

```powershell
.\docker.ps1 start
```

**Option 2: Docker Compose**

```bash
docker-compose up -d
```

**Option 3: Docker CLI**

```bash
docker run -d \
  -p 3000:3000 \
  --env-file .env.local \
  --name campusconnect-app \
  campusconnect:latest
```

### Stop Container

**PowerShell:**

```powershell
.\docker.ps1 stop
```

**Docker:**

```bash
docker-compose down
```

### View Logs

**PowerShell:**

```powershell
.\docker.ps1 logs
```

**Docker:**

```bash
docker-compose logs -f campusconnect-app
```

### Check Container Status

**PowerShell:**

```powershell
.\docker.ps1 status
.\docker.ps1 health
```

**Docker:**

```bash
docker ps -a
docker inspect campusconnect-app
```

---

## Development Environment

### Start Development Container

```powershell
.\docker.ps1 dev
```

Or:

```bash
docker-compose -f docker-compose.dev.yml up
```

### Hot Reload

Changes to files in these directories trigger automatic reload:

```
app/
components/
lib/
hooks/
tests/
```

Excluded from hot reload:

```
node_modules/
.next/
test-reports/
test-results/
```

### Access Development Shell

```powershell
.\docker.ps1 dev-shell
```

Or:

```bash
docker exec -it campusconnect-dev /bin/sh
```

### Install Dependencies in Dev Container

```bash
docker exec -it campusconnect-dev npm install <package-name>
```

### Run Tests in Container

```bash
docker exec campusconnect-dev npm test
docker exec campusconnect-dev npm run test:e2e
```

---

## Production Deployment

### Pre-Deployment Checklist

- [ ] Update environment variables for production URLs
- [ ] Enable HTTPS/SSL via reverse proxy
- [ ] Configure backup strategy
- [ ] Set up log aggregation
- [ ] Test load (simulate 10k+ users)
- [ ] Enable monitoring (Prometheus/Grafana)
- [ ] Configure auto-restart policies
- [ ] Enable container scanning
- [ ] Set up CI/CD pipeline
- [ ] Document deployment procedure

### Environment Setup

```bash
# Production .env.local
NEXT_PUBLIC_SUPABASE_URL=https://prod-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=prod-anon-key
NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL=https://yourdomain.com
```

### Deploy to Docker Hub

```bash
# 1. Login to Docker Hub
docker login

# 2. Tag image
docker tag campusconnect:latest username/campusconnect:latest
docker tag campusconnect:latest username/campusconnect:1.0.0

# 3. Push to Docker Hub
docker push username/campusconnect:latest
docker push username/campusconnect:1.0.0
```

### Deploy to AWS ECR

```bash
# 1. Create ECR repository
aws ecr create-repository --repository-name campusconnect

# 2. Login to ECR
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account-id>.dkr.ecr.us-east-1.amazonaws.com

# 3. Tag and push
docker tag campusconnect:latest <account-id>.dkr.ecr.us-east-1.amazonaws.com/campusconnect:latest
docker push <account-id>.dkr.ecr.us-east-1.amazonaws.com/campusconnect:latest
```

### Deploy to Azure Container Registry

```bash
# 1. Create ACR
az acr create --resource-group myResourceGroup --name myacr --sku Basic

# 2. Login
az acr login --name myacr

# 3. Tag and push
docker tag campusconnect:latest myacr.azurecr.io/campusconnect:latest
docker push myacr.azurecr.io/campusconnect:latest
```

### Deploy to Kubernetes

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: campusconnect
spec:
  replicas: 3
  selector:
    matchLabels:
      app: campusconnect
  template:
    metadata:
      labels:
        app: campusconnect
    spec:
      containers:
        - name: campusconnect
          image: campusconnect:latest
          ports:
            - containerPort: 3000
          env:
            - name: NEXT_PUBLIC_SUPABASE_URL
              valueFrom:
                secretKeyRef:
                  name: campusconnect-secret
                  key: supabase-url
          resources:
            limits:
              cpu: "2"
              memory: "2Gi"
            requests:
              cpu: "1"
              memory: "1Gi"
          livenessProbe:
            httpGet:
              path: /api/health
              port: 3000
            initialDelaySeconds: 40
            periodSeconds: 30
          readinessProbe:
            httpGet:
              path: /api/health
              port: 3000
            initialDelaySeconds: 10
            periodSeconds: 10
```

---

## Troubleshooting

### Container Fails to Start

**Check logs:**

```bash
docker-compose logs campusconnect-app
```

**Common issues:**

- Missing `.env.local` file
- Invalid environment variables
- Port 3000 already in use
- Out of disk space

### Port 3000 Already in Use

**Windows:**

```powershell
netstat -ano | findstr :3000
taskkill /PID <PID> /F
```

**Linux/macOS:**

```bash
lsof -ti:3000 | xargs kill -9
```

**Use different port:**

```yaml
ports:
  - "3001:3000" # Use 3001 instead
```

### Changes Not Reflected

**Production (rebuild required):**

```bash
docker-compose up --build -d
```

**Development (should auto-reload):**

```bash
docker-compose -f docker-compose.dev.yml restart
```

### Health Check Failing

**Check endpoint directly:**

```bash
curl http://localhost:3000/api/health
```

**Likely causes:**

- Application not ready yet (wait 40s)
- Network connectivity issue
- Application error

### Image Size Too Large

**Check image size:**

```bash
docker images | grep campusconnect
```

**Reduce size:**

- Remove unnecessary dependencies from package.json
- Use `.dockerignore` to exclude files
- Enable BuildKit cache

### Memory Issues

**Monitor memory:**

```bash
docker stats campusconnect-app
```

**Increase limits:**

```yaml
deploy:
  resources:
    limits:
      memory: 4G # Increased from 2G
```

### Database Connection Issues

**Test connection from container:**

```bash
docker exec campusconnect-app curl $NEXT_PUBLIC_SUPABASE_URL
```

**Check environment variables:**

```bash
docker exec campusconnect-app env | grep SUPABASE
```

---

## Best Practices

### Image Management

✅ **Use specific versions:** `node:20-alpine` (not `:latest`)  
✅ **Tag images:** `:latest`, `:1.0.0`, `:staging`  
✅ **Use multi-stage builds:** Reduces final image size  
✅ **Keep images small:** Use Alpine Linux base  
✅ **Update base images:** Regular security updates

### Security

✅ **Non-root user:** Container runs as `nextjs` (UID 1001)  
✅ **Read-only filesystem:** Prevents modifications  
✅ **No secrets in images:** Use environment variables  
✅ **Scan images:** Use Trivy or Docker Scout  
✅ **Minimal dependencies:** Only what's needed

### Performance

✅ **Resource limits:** CPU and memory bounds  
✅ **Health checks:** Monitor container state  
✅ **Caching layers:** Optimize build performance  
✅ **tmpfs cache:** In-memory cache for speed  
✅ **Connection pooling:** Supabase pooling enabled

### Monitoring

✅ **Health endpoint:** `/api/health` checked every 30s  
✅ **Logs:** View with `docker logs` or log aggregation  
✅ **Metrics:** CPU, memory, disk usage  
✅ **Alerts:** Container restart, health check failures

### Deployment

✅ **Blue-green deployment:** Two environments  
✅ **Rolling updates:** Gradual service transition  
✅ **Rollback plan:** Revert to previous image  
✅ **Backup strategy:** Database and volumes  
✅ **Load balancing:** Distribute across instances

---

## PowerShell Helper Commands

All commands available via `.\docker.ps1`:

```powershell
# Production
.\docker.ps1 build      # Build image
.\docker.ps1 start      # Start container
.\docker.ps1 stop       # Stop container
.\docker.ps1 restart    # Restart container
.\docker.ps1 logs       # View logs
.\docker.ps1 shell      # Interactive shell
.\docker.ps1 clean      # Remove container/image

# Development
.\docker.ps1 dev        # Start dev environment
.\docker.ps1 dev-stop   # Stop dev environment
.\docker.ps1 dev-logs   # View dev logs
.\docker.ps1 dev-shell  # Dev container shell

# Utilities
.\docker.ps1 status     # Container status
.\docker.ps1 health     # Health status
.\docker.ps1 prune      # Clean unused resources
.\docker.ps1 help       # Show all commands
```

---

## Related Documentation

- [README.md](README.md) - Quick start
- [PROJECT.md](PROJECT.md) - Platform documentation
- [TESTING.md](TESTING.md) - Testing guide
- [API.md](API.md) - API reference
- [DEVELOPMENT.md](DEVELOPMENT.md) - Development setup

---

**Last Updated:** February 3, 2026  
**Version:** 1.0.0
