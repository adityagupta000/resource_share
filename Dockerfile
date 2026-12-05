# CampusConnect production app and worker images.

# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder

RUN apk add --no-cache \
    libc6-compat \
    python3 \
    make \
    g++

WORKDIR /app

ENV npm_config_nodedir=/usr/local
ENV npm_config_cache=/tmp/npm-cache

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
RUN npm run build

FROM node:22-alpine AS runner

RUN apk add --no-cache tini

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/scripts/seed-admin.js ./scripts/seed-admin.js
COPY --from=builder --chown=nextjs:nodejs /app/scripts/database-connection.js ./scripts/database-connection.js
COPY --from=builder --chown=nextjs:nodejs /app/scripts/private-object-storage.js ./scripts/private-object-storage.js

RUN mkdir -p .next/cache/fetch-cache .next/cache/images data/uploads && \
    chown -R nextjs:nodejs .next data

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD node -e "const http=require('node:http');const port=Number(process.env.PORT)||3000;http.get({host:'127.0.0.1',port,path:'/api/health/ready'},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.js"]

FROM node:22-alpine AS cron

WORKDIR /app
ENV npm_config_cache=/tmp/npm-cache

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && rm -rf /tmp/npm-cache

COPY scripts/cron-service.js ./scripts/
COPY scripts/cleanup-service.js ./scripts/
COPY scripts/private-file-storage.js ./scripts/
COPY scripts/private-object-storage.js ./scripts/
COPY scripts/database-connection.js ./scripts/
ENV NODE_ENV=production
CMD ["node", "scripts/cron-service.js"]

FROM node:22-alpine AS backup

WORKDIR /app
ENV npm_config_cache=/tmp/npm-cache

RUN apk add --no-cache ca-certificates postgresql18-client
ENV PGSSLROOTCERT=/etc/ssl/cert.pem

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && rm -rf /tmp/npm-cache

COPY scripts/backup-service.js ./scripts/
COPY scripts/private-object-storage.js ./scripts/
COPY scripts/database-connection.js ./scripts/
ENV NODE_ENV=production
CMD ["node", "scripts/backup-service.js"]

# The default image is the web application; workers remain explicit targets.
FROM runner AS default