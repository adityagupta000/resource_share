# Docker Guide

The canonical local stack is defined in [`compose.yaml`](../compose.yaml). It
starts PostgreSQL, the Next.js app, a cleanup worker, Mailpit, and an on-demand
backup worker. The stack is intended for local/self-hosted evaluation; production
deployments should put the app behind HTTPS and configure external SMTP and
durable storage.

## Start the stack

1. Run setup. If `.env` does not exist, it creates one with unique database
   role passwords and a valid JWT secret, without printing secret values. An
   existing `.env` is never overwritten.
2. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` for the one-shot operator
   command.
3. Start the local stack and provision the first administrator before student
   signup:

```bash
bash setup.sh
docker compose -f compose.yaml run --rm admin-provisioner
```

On Windows, `setup.bat` performs the same setup. To generate a fresh environment
file explicitly without overwriting an existing file, run
`node scripts/generate-secrets.js --output-file .env`.

The application is at `http://localhost:3000`; Mailpit is at
`http://localhost:8025`. The Compose ports bind to loopback by default. On
Windows, use `setup.bat`. Setup waits for database and app health and prints
the admin-provisioning command.

The administrator command runs a short-lived container with the database-owner
credentials and the requested admin credentials. Those admin credentials are
not passed to the long-running web container. Running it again for the same
administrator is an idempotent success; it refuses to promote an existing
student or create the first administrator after unrelated accounts exist.

## Services and image targets

| Service | Purpose |
| --- | --- |
| `db` | PostgreSQL 17; initializes schemas and runtime roles on a fresh volume |
| `app` | Next.js standalone production image (`runner` target) |
| `cron` | Scheduled cleanup worker (`cron` target) |
| `backup` | On-demand paired recovery backup (`backup` target; operations profile) |
| `admin-provisioner` | One-shot first-administrator provisioning (operations profile) |
| `mailpit` | Local SMTP sink and inbox UI |

[`Dockerfile`](../Dockerfile) uses a Node.js 22 Alpine multi-stage image for the
app and workers. For local installs, use Node.js 22.13 or newer, as required
by the locked `pdfjs-dist` release. The build stage
installs the native build tools needed by Argon2; runtime worker targets omit
development packages and lifecycle scripts.

Private uploads are stored in the `private_uploads` volume. Database data and
backups use separate Compose volumes.

## Hosted settings

For a hosted single-instance Compose deployment, supply:

- `APP_URL` as the canonical HTTPS origin (no path or trailing application
  route), and `SESSION_COOKIE_SECURE=true`.
- `EMAIL_CONFIRMATION_REQUIRED=true`.
- A working SMTP service through `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
  `SMTP_PASS`, and a verified `SMTP_FROM` sender. Remote SMTP uses STARTTLS on
  ports other than 465; port 465 uses direct TLS. Certificate verification is
  enabled for both.
- Persistent storage for both `postgres_data` and `private_uploads`. Keep both
  in the same backup and recovery set.
- A trusted HTTPS reverse proxy that forwards the original `Host` and
  sets `X-Forwarded-Proto` to the verified external scheme, strips
  client-supplied forwarded headers, and overwrites `X-CampusConnect-Client-IP`
  with the verified client address.

The web app does not depend on Mailpit. Local setup starts Mailpit for the demo;
hosted deployments using external SMTP can start only the required services:

```bash
docker compose -f compose.yaml up -d --build db
docker compose -f compose.yaml run --rm admin-provisioner
docker compose -f compose.yaml up -d --build app cron
```

Provision the first administrator before starting the app or exposing the
proxy to students.

This deployment path uses the bundled PostgreSQL service on the private
Compose network. External TLS PostgreSQL is not a supported Compose path:
the app client has TLS options, but cron, backup, and admin provisioning do not
share a verified external-TLS configuration.

## Common commands

```bash
# Rebuild and start the local demo stack, including Mailpit
docker compose -f compose.yaml up -d --build

# Status and logs
docker compose -f compose.yaml ps
docker compose -f compose.yaml logs -f
docker compose -f compose.yaml logs -f app

# Stop while preserving data
docker compose -f compose.yaml down

# Destructive: stop and remove all database, upload, and backup volumes
docker compose -f compose.yaml down -v
```

Equivalent shortcuts are available as `npm run docker:up`,
`npm run docker:down`, `npm run docker:logs`, and `npm run docker:ps`.

## Validate the configuration

After setting the required secrets in `.env`, run:

```bash
docker compose -f compose.yaml config --quiet
.\validate-docker.ps1
```

The persistent app, database, and cleanup worker use `restart: unless-stopped`.
The backup and admin-provisioner jobs explicitly use `restart: "no"` so they
remain one-shot operations.

The PowerShell validator supplies disposable values only for Compose
interpolation; it does not start containers or replace the secrets in `.env`.

## Paired backup and restore

The `backup` service is an on-demand Compose service. Create one recovery set
from the repository root:

```bash
COMPOSE_PROJECT_NAME=campusconnect bash scripts/manual-backup.sh
```

The script pauses the running `app` and `cron` services and resumes whichever
were running even if backup creation fails. Each set contains a compressed
database dump, a private-object tar archive, a manifest with SHA-256 checksums,
and a per-object inventory for checksum verification. The local Compose set is
stored in the project-specific Docker-managed `backups` volume.

The prepared hosted workflows use a PostgreSQL exported snapshot and matching
private-object inventory to tolerate concurrent uploads; a deletion that races
the object read causes the run to fail instead of saving an incomplete set.
After configuration and publication on the default branch, GitHub Actions
runs cleanup around 02:17 UTC and encrypted backup around 03:17 UTC. The
encrypted archive is copied to a private Google Drive folder, not uploaded as a
GitHub artifact. Both workflows share a concurrency group. They are not active
yet; see [disaster recovery](DISASTER_RECOVERY.md) for required secrets,
retention, and restore-key recovery.

## Resetting disposable test data

The reset scripts accept only the Compose project named `cc-disposable` and
require typing `DELETE cc-disposable`. They execute the checked-in SQL through
the `db` service and return a nonzero status on failure. Use a disposable
project with its own Compose-managed volumes; these scripts refuse other
project names, including `campusconnect-demo`.

```bash
bash scripts/delete-data.sh cc-disposable
```

On Windows, run `scripts\delete-data.bat cc-disposable`.

Restore into a new project with a separate environment file—never into a
project containing data:

```bash
scripts/restore-backup.sh \
  /path/to/backup_<id>.manifest.json \
  cc-restore-2026-11-27 \
  /path/to/restore.env
docker compose --env-file /path/to/restore.env \
  --project-name cc-restore-2026-11-27 -f compose.yaml up -d app cron
```

The restore script verifies the manifest and archive checksums before creating
target resources. For new-format backups, it also verifies every restored
private object against the manifest inventory. It rejects existing project
containers, volumes, and networks, then restores the database and uploads into
the new project's volumes. If restore fails, leave that disposable project stopped and investigate
it; production writers remain unaffected. To retry, use a different new project
name rather than deleting or reusing a target that may contain partial data.

The Compose `cron` worker is the only supported scheduler for item archival and
private-file cleanup; it runs daily at 02:00 UTC. The pg_cron item-archival job
is removed from fresh setup and unscheduled by a forward migration on existing
volumes. A separate external HTTP cleanup endpoint is not supported.
