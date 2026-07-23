# Dockerfile for CampusConnect Next.js Application
# Multi-stage build for optimized production image
# Supports 10,000+ concurrent users with sub-200ms response times

# syntax=docker/dockerfile:1

# Stage 1: Builder
FROM node:22-alpine AS builder

LABEL maintainer="campusconnect-team@example.com"
LABEL version="2.0.0"
LABEL description="CampusConnect - College Resource Management Platform"

# Build tools needed to compile argon2 native addon
RUN apk add --no-cache \
    libc6-compat \
    python3 \
    make \
    g++ \
    && apk upgrade --no-cache

WORKDIR /app

# Tell node-gyp to use the headers already in the image instead of downloading them
# (Alpine uses musl so node-gyp falls back to unofficial-builds.nodejs.org, which times out)
ENV npm_config_nodedir=/usr/local

# Copy package files
COPY package.json package-lock.json* ./

# Install ALL dependencies (production + dev) for building
RUN npm ci && npm cache clean --force

# Copy source code
COPY . .

# Set build-time environment variables
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

# Build the application
RUN npm run build

# Stage 3: Runner (Production Web App)
FROM node:22-alpine AS runner

# Install runtime dependencies for healthcheck
RUN apk add --no-cache \
    curl \
    tini \
    && apk upgrade --no-cache

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Create a non-root user for security
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Copy necessary files from builder with proper permissions
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Copy standalone build
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Set proper permissions
RUN chown -R nextjs:nodejs /app

# Pre-create cache directories with correct ownership so Next.js can write
# fetch-cache and image-optimization cache at runtime without permission
# errors (avoids EACCES spam in logs and silently-disabled caching).
RUN mkdir -p .next/cache/fetch-cache .next/cache/images && \
    chown -R nextjs:nodejs .next/cache

# Pre-create uploads directory with correct ownership for file uploads
# This will be mounted as a volume but needs to exist with proper permissions
RUN mkdir -p public/uploads && \
    chown -R nextjs:nodejs public/uploads

# Switch to non-root user
USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/api/health', (r) => {process.exit(r.statusCode === 200 ? 0 : 1)})"

# Use tini as init system for proper signal handling
ENTRYPOINT ["/sbin/tini", "--"]

# Start the application
CMD ["node", "server.js"]

# Stage 4: Cron Service (Separate runtime target)
FROM node:22-alpine AS cron

WORKDIR /app

# cron-service.js only uses node-cron + pg (pure JS) — no native addons needed
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# Copy cron script
COPY scripts/cron-service.js ./scripts/

# Set environment variables
ENV NODE_ENV=production

# Run the cron service
CMD ["node", "scripts/cron-service.js"]

# Stage 5: Backup Service (Automated database backups)
FROM node:22-alpine AS backup

WORKDIR /app

# Install PostgreSQL client for pg_dump
RUN apk add --no-cache postgresql-client

# backup-service.js only uses node-cron + child_process/fs — no native addons needed
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# Copy backup script
COPY scripts/backup-service.js ./scripts/

# Set environment variables
ENV NODE_ENV=production

# Run the backup service
CMD ["node", "scripts/backup-service.js"]