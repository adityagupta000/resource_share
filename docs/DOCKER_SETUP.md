# Docker Setup & Deployment

> Complete guide to containerizing, building, and deploying CampusConnect with Docker

## Quick Start

### Windows (PowerShell) - Recommended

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

## Docker Files Overview

### Dockerfile (Production)

Multi-stage build optimized for production deployment:

**Architecture:**

```
Stage 1: Dependencies      Stage 2: Builder         Stage 3: Runner
                   
 node:20-alpine          node:20-alpine         node:20-alpine
                                                             
 Install deps      Build Next.js   Copy build  
 package.json             Standalone             Run server  
                   
   ~500MB                     ~800MB                    ~150MB
```

**Dockerfile:**

```dockerfile
# Stage 1: Dependencies
FROM node:20-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --only=production

# Stage 2: Builder
FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Stage 3: Runner (Production)
FROM node:20-alpine AS runner
WORKDIR /app

# Security: Run as non-root user
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Install runtime dependencies
RUN apk add --no-cache curl tini

# Copy standalone build
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Set permissions
RUN chown -R nextjs:nodejs /app

USER nextjs

EXPOSE 3000

ENV NODE_ENV production
ENV PORT 3000
ENV HOSTNAME "0.0.0.0"

# Use tini for proper signal handling
ENTRYPOINT ["/sbin/tini", "--"]

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD curl -f http://localhost:3000/api/health || exit 1

CMD ["node", "server.js"]
```

**Features:**

 Node 20 LTS (latest stable)  
 Alpine Linux (15MB base, secure)  
 Multi-stage build (reduces image size from 800MB → 150MB)  
 Non-root user for security  
 Tini for proper signal handling  
 Health checks every 30s  
 Standalone build (no node_modules in production)

### Dockerfile.dev (Development)

Development-optimized container with hot reload:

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

 Git support for version control  
 All devDependencies installed  
 Hot reload with file watching  
 Development-optimized (no minimization)

---

## Docker Compose Configuration

### docker-compose.yml (Production)

Production-ready container orchestration:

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

 Resource limits (2 CPU, 2GB RAM max)  
 Health checks every 30s  
 Security hardening (read-only filesystem)  
 Temporary in-memory cache (500MB)  
 Graceful restarts  
 Environment variable support

**Resource Allocation:**

| Resource | Reservation | Limit   | Purpose               |
| -------- | ----------- | ------- | --------------------- |
| CPU      | 1 core      | 2 cores | Handle traffic spikes |
| Memory   | 1GB         | 2GB     | Prevent OOM kills     |
| Cache    | -           | 500MB   | Next.js build cache   |
| Temp     | -           | 100MB   | Temporary files       |

### docker-compose.dev.yml (Development)

Development-optimized compose file with volume mounts:

```yaml
version: "3.8"

services:
  campusconnect-dev:
    build:
      context: .
      dockerfile: Dockerfile.dev
    image: campusconnect:dev
    container_name: campusconnect-dev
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

 File watching with polling (Windows compatibility)  
 Volume mounts for hot reload  
 Interactive terminal access  
 Development-optimized

---

## Building Images

### Production Image

**Method 1: PowerShell Helper (Windows)**

```powershell
.\docker.ps1 build
```

**Method 2: Docker Compose**

```bash
docker-compose build
```

**Method 3: Docker CLI**

```bash
docker build -t campusconnect:latest .
```

**With BuildKit (Faster builds):**

```bash
# Windows PowerShell
$env:DOCKER_BUILDKIT=1
docker build -t campusconnect:latest .

# Linux/macOS
DOCKER_BUILDKIT=1 docker build -t campusconnect:latest .
```

### Development Image

```bash
docker-compose -f docker-compose.dev.yml build
```

### Build Performance Tips

 Enable BuildKit for parallel builds  
 Use `.dockerignore` to exclude unnecessary files  
 Run `npm ci` instead of `npm install`  
 Leverage layer caching (order matters!)

**Build Time Comparison:**

| Method   | First Build | Rebuild | Cache Hit |
| -------- | ----------- | ------- | --------- |
| Standard | ~5 min      | ~3 min  | ~1 min    |
| BuildKit | ~3 min      | ~1 min  | ~10s      |

---

## Running Containers

### Start Production Container

**Method 1: PowerShell Helper**

```powershell
.\docker.ps1 start
```

**Method 2: Docker Compose**

```bash
docker-compose up -d
```

**Method 3: Docker CLI**

```bash
docker run -d \
  -p 3000:3000 \
  --env-file .env.local \
  --name campusconnect-app \
  --restart unless-stopped \
  campusconnect:latest
```

### Stop Container

```powershell
.\docker.ps1 stop          # PowerShell
docker-compose down        # Docker Compose
docker stop campusconnect-app  # Docker CLI
```

### Restart Container

```powershell
.\docker.ps1 restart       # PowerShell
docker-compose restart     # Docker Compose
docker restart campusconnect-app  # Docker CLI
```

### View Logs

**Real-time logs:**

```powershell
.\docker.ps1 logs           # PowerShell (last 50 lines + follow)
docker-compose logs -f      # Docker Compose
docker logs -f campusconnect-app  # Docker CLI
```

**Last 100 lines:**

```bash
docker-compose logs --tail=100 campusconnect-app
```

### Execute Shell Commands

**Interactive shell:**

```powershell
.\docker.ps1 shell          # PowerShell
docker exec -it campusconnect-app /bin/sh  # Docker
```

**Run single command:**

```bash
docker exec campusconnect-app node --version
docker exec campusconnect-app npm run build
```

---

## Development Workflow

### Start Development Environment

```powershell
.\docker.ps1 dev            # PowerShell
docker-compose -f docker-compose.dev.yml up  # Docker Compose
```

### Hot Reload

File changes in these directories trigger automatic reload:

```
 app/                     # Routes and layouts
 components/              # React components
 lib/                     # Utility functions
 hooks/                   # Custom hooks
 middleware.ts            # Middleware
```

**Excluded from hot reload:**

```
 node_modules/
 .next/
 test-reports/
 test-results/
```

### Development Shell

```powershell
.\docker.ps1 dev-shell      # PowerShell
docker exec -it campusconnect-dev /bin/sh  # Docker
```

### Install Dependencies in Dev Container

```bash
docker exec -it campusconnect-dev npm install package-name
docker exec -it campusconnect-dev npm install -D dev-package
```

### Run Tests in Container

```bash
docker exec campusconnect-dev npm test
docker exec campusconnect-dev npm run test:e2e
docker exec campusconnect-dev npm run test:coverage
```

---

## Production Deployment

### Pre-Deployment Checklist

- [ ] Update environment variables for production URLs
- [ ] Enable HTTPS/SSL via reverse proxy (Nginx, Traefik)
- [ ] Configure database backup strategy (daily recommended)
- [ ] Set up log aggregation (ELK Stack, Loki, CloudWatch)
- [ ] Test load (simulate 10,000+ concurrent users)
- [ ] Enable monitoring (Prometheus, Grafana, Datadog)
- [ ] Configure auto-restart policies
- [ ] Enable container image scanning (Trivy, Snyk)
- [ ] Set up CI/CD pipeline (GitHub Actions, GitLab CI)
- [ ] Document deployment procedure and rollback steps
- [ ] Configure CDN for static assets (Cloudflare, CloudFront)
- [ ] Set up alerts (container restart, health check failures)

### Environment Setup

**Production `.env.local`:**

```bash
NEXT_PUBLIC_SUPABASE_URL=https://prod-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=prod-anon-key-here
NEXT_PUBLIC_DEV_SUPABASE_REDIRECT_URL=https://yourdomain.com

# Optional: External monitoring
SENTRY_DSN=https://xxx@sentry.io/xxx
APM_SERVER=https://apm.example.com
```

### Deploy to Container Registries

**Docker Hub:**

```bash
# 1. Login to Docker Hub
docker login

# 2. Tag image with version
docker tag campusconnect:latest username/campusconnect:latest
docker tag campusconnect:latest username/campusconnect:2.0.0

# 3. Push to Docker Hub
docker push username/campusconnect:latest
docker push username/campusconnect:2.0.0
```

**AWS ECR:**

```bash
# 1. Create ECR repository
aws ecr create-repository --repository-name campusconnect

# 2. Login to ECR
aws ecr get-login-password --region us-east-1 | \
  docker login --username AWS --password-stdin <account-id>.dkr.ecr.us-east-1.amazonaws.com

# 3. Tag and push
docker tag campusconnect:latest <account-id>.dkr.ecr.us-east-1.amazonaws.com/campusconnect:latest
docker push <account-id>.dkr.ecr.us-east-1.amazonaws.com/campusconnect:latest
```

**Azure Container Registry:**

```bash
# 1. Create ACR
az acr create --resource-group myResourceGroup --name myacr --sku Basic

# 2. Login
az acr login --name myacr

# 3. Tag and push
docker tag campusconnect:latest myacr.azurecr.io/campusconnect:latest
docker push myacr.azurecr.io/campusconnect:latest
```

**Google Container Registry:**

```bash
# 1. Configure authentication
gcloud auth configure-docker

# 2. Tag and push
docker tag campusconnect:latest gcr.io/<project-id>/campusconnect:latest
docker push gcr.io/<project-id>/campusconnect:latest
```

### Deploy to Kubernetes

**Deployment manifest:**

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: campusconnect
  labels:
    app: campusconnect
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
            - name: NEXT_PUBLIC_SUPABASE_ANON_KEY
              valueFrom:
                secretKeyRef:
                  name: campusconnect-secret
                  key: supabase-anon-key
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
          securityContext:
            runAsNonRoot: true
            runAsUser: 1001
            readOnlyRootFilesystem: true
---
apiVersion: v1
kind: Service
metadata:
  name: campusconnect-service
spec:
  selector:
    app: campusconnect
  ports:
    - protocol: TCP
      port: 80
      targetPort: 3000
  type: LoadBalancer
```

**Apply deployment:**

```bash
kubectl apply -f deployment.yaml
kubectl get pods -l app=campusconnect
kubectl logs -f deployment/campusconnect
```

---

## Health Checks

### Health Endpoint

CampusConnect includes a health check endpoint at `/api/health`:

```typescript
// app/api/health/route.ts
export async function GET() {
  return Response.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
  });
}
```

**Response example:**

```json
{
  "status": "healthy",
  "timestamp": "2026-02-19T10:30:00.000Z",
  "uptime": 3600.5,
  "memory": {
    "rss": 150000000,
    "heapTotal": 120000000,
    "heapUsed": 80000000,
    "external": 2000000
  }
}
```

### Docker Health Check

Docker automatically checks health every 30s:

```bash
# Check health via PowerShell
.\docker.ps1 health

# Check health via curl
curl http://localhost:3000/api/health

# Check Docker health status
docker inspect --format='{{.State.Health.Status}}' campusconnect-app
```

**Health States:**

- `starting` - Container just started (40s grace period)
- `healthy` - Health check passed (3 consecutive successes)
- `unhealthy` - Health check failed (3 consecutive failures)

---

## Troubleshooting

### Container Fails to Start

**Check logs:**

```powershell
.\docker.ps1 logs
docker-compose logs campusconnect-app
```

**Common issues:**

 Missing `.env.local` file → Copy from `.env.example`  
 Invalid environment variables → Check Supabase credentials  
 Port 3000 already in use → Kill process or use different port  
 Out of disk space → Run `docker system prune -a`

### Port 3000 Already in Use

**Windows PowerShell:**

```powershell
# Find process using port 3000
netstat -ano | findstr :3000

# Kill process
taskkill /PID <PID> /F
```

**Linux/macOS:**

```bash
lsof -ti:3000 | xargs kill -9
```

**Use different port in docker-compose.yml:**

```yaml
ports:
  - "3001:3000" # Access via http://localhost:3001
```

### Changes Not Reflected

**Production (rebuild required):**

```powershell
.\docker.ps1 stop
.\docker.ps1 build
.\docker.ps1 start
```

**Development (should auto-reload):**

```powershell
.\docker.ps1 dev-stop
.\docker.ps1 dev
```

### Health Check Failing

**Check endpoint directly:**

```bash
curl -v http://localhost:3000/api/health
```

**Likely causes:**

- Application not ready yet (wait 40s for start_period)
- Network connectivity issue
- Application error (check logs)
- Firewall blocking request

**Temporary disable health check:**

```yaml
# docker-compose.yml
# Comment out healthcheck section
# healthcheck:
#   test: ["CMD", "curl", "-f", "http://localhost:3000/api/health"]
```

### Image Size Too Large

**Check image size:**

```bash
docker images | grep campusconnect
```

**Expected sizes:**

- Production: 150-200MB
- Development: 400-500MB

**Reduce size:**

1. Remove unnecessary dependencies from `package.json`
2. Use `.dockerignore` to exclude files:

```
# .dockerignore
node_modules
.next
test-reports
test-results
.git
*.md
.vscode
```

3. Enable BuildKit cache
4. Use Alpine base image (already implemented)

### Memory Issues

**Monitor memory usage:**

```bash
docker stats campusconnect-app
```

**Increase limits in docker-compose.yml:**

```yaml
deploy:
  resources:
    limits:
      memory: 4G # Increased from 2G
```

**Node.js memory options:**

```yaml
environment:
  - NODE_OPTIONS="--max-old-space-size=3072" # 3GB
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

**Common issues:**

- Incorrect Supabase URL format (must include `https://`)
- Anon key mismatch
- Network firewall blocking Supabase
- Container DNS (check `/etc/resolv.conf`)

---

## Best Practices

### Image Management

 **Use specific versions:** `node:20-alpine` (not `:latest`)  
 **Tag images properly:** `:latest`, `:2.0.0`, `:staging`  
 **Multi-stage builds:** Reduces final image size by 75%  
 **Keep images small:** Use Alpine Linux (15MB base)  
 **Regular updates:** Update base images monthly (security patches)  
 **Scan for vulnerabilities:** Use Trivy or Docker Scout

### Security

 **Non-root user:** Container runs as `nextjs` (UID 1001)  
 **Read-only filesystem:** Prevents malicious modifications  
 **No secrets in images:** Always use environment variables  
 **Minimal attack surface:** Only install necessary packages  
 **Security scanning:** Automated vulnerability checks  
 **Network isolation:** Use Docker networks for service communication

### Performance

 **Resource limits:** Set CPU and memory bounds  
 **Health checks:** Monitor container state proactively  
 **Caching layers:** Optimize build performance  
 **tmpfs cache:** In-memory cache for speed (500MB)  
 **Connection pooling:** Supabase pooling enabled  
 **Image caching:** Use BuildKit for faster builds

### Monitoring

 **Health endpoint:** `/api/health` checked every 30s  
 **Structured logs:** JSON format for log aggregation  
 **Metrics:** CPU, memory, disk usage tracking  
 **Alerts:** Container restart, health check failures  
 **Uptime tracking:** Monitor availability (target: 99.9%)

### Deployment Strategy

 **Blue-green deployment:** Zero-downtime deployments  
 **Rolling updates:** Gradual service transition  
 **Rollback plan:** Keep previous 3 image versions  
 **Backup strategy:** Daily database backups  
 **Load balancing:** Distribute across 3+ instances

---

## PowerShell Helper Script

All commands available via `.\docker.ps1`:

### Production Commands

```powershell
.\docker.ps1 build      # Build production image
.\docker.ps1 start      # Start container
.\docker.ps1 stop       # Stop container
.\docker.ps1 restart    # Restart container
.\docker.ps1 logs       # View logs (last 50 lines + follow)
.\docker.ps1 shell      # Interactive shell
.\docker.ps1 clean      # Remove container and image
```

### Development Commands

```powershell
.\docker.ps1 dev        # Start dev environment
.\docker.ps1 dev-stop   # Stop dev environment
.\docker.ps1 dev-logs   # View dev logs
.\docker.ps1 dev-shell  # Dev container shell
```

### Utility Commands

```powershell
.\docker.ps1 status     # Container status
.\docker.ps1 health     # Health check
.\docker.ps1 prune      # Clean unused resources
.\docker.ps1 help       # Show all commands
```

**Example workflow:**

```powershell
# Build and start
.\docker.ps1 build
.\docker.ps1 start
.\docker.ps1 health

# View logs
.\docker.ps1 logs

# Stop when done
.\docker.ps1 stop
```

---

## CI/CD Integration

### GitHub Actions Example

```yaml
name: Build and Push Docker Image

on:
  push:
    branches: [main]
  release:
    types: [published]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Login to Docker Hub
        uses: docker/login-action@v3
        with:
          username: ${{ secrets.DOCKERHUB_USERNAME }}
          password: ${{ secrets.DOCKERHUB_TOKEN }}

      - name: Build and push
        uses: docker/build-push-action@v5
        with:
          context: .
          push: true
          tags: |
            username/campusconnect:latest
            username/campusconnect:${{ github.sha }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
```

---

## Related Documentation

- [Project Overview](PROJECT_OVERVIEW.md) - Platform features and capabilities
- [Architecture](ARCHITECTURE.md) - System design and structure
- [Technology Stack](TECHNOLOGY_STACK.md) - All technologies used
- [Getting Started](GETTING_STARTED.md) - Installation guide
- [API Documentation](API_DOCUMENTATION.md) - API endpoints

---

**Last Updated:** February 19, 2026  
**Version:** 2.0.0
