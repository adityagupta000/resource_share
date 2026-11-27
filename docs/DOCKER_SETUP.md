# Docker Setup

For the supported local stack, follow [Docker Guide](DOCKER_GUIDE.md). It
documents the canonical `compose.yaml`, required secrets, services, ports, and
data volumes.

Quick start:

```bash
cp .env.template .env
# Set database/session secrets and one-time ADMIN_EMAIL/ADMIN_PASSWORD in .env.
bash setup.sh
docker compose -f compose.yaml run --rm admin-provisioner
```

The app is available at `http://localhost:3000`; Mailpit is available at
`http://localhost:8025`. On Windows, use `setup.bat`. The first-admin command
must run before student signup and may be repeated safely for the same admin.

For a hosted single-instance deployment, configure the canonical HTTPS
`APP_URL`, secure session cookies, email confirmation, working external SMTP,
persistent PostgreSQL and private-upload volumes, and a trusted proxy that
sets the canonical `Host`, overwrites `X-Forwarded-Proto` with the verified
external scheme, strips client-supplied forwarded headers, and overwrites
`X-CampusConnect-Client-IP` with the verified address. Start only `db`, `app`,
and `cron` to avoid starting Mailpit. Start the database, provision the first
admin, then start `app` and `cron` before exposing the proxy. External TLS
PostgreSQL is not part of this supported Compose deployment path.
