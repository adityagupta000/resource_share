# Docker Guide

- [Choose a deployment](#choose-a-deployment) · [Start the stack](#start-the-stack) · [Manual environment setup](#manual-environment-setup)
- [Services and image targets](#services-and-image-targets) · [Hosted settings](#hosted-settings) · [Common commands](#common-commands)
- [Validate the configuration](#validate-the-configuration) · [Paired backup and restore](#paired-backup-and-restore) · [Resetting disposable test data](#resetting-disposable-test-data)
- [Native development](#native-development) · [Hosted Compose startup sequence](#hosted-compose-startup-sequence) · [Proxy identity and quota behavior](#proxy-identity-and-quota-behavior)
- [Compose file history](#compose-file-history) · [Environment template](#environment-template) · [Start from a fresh checkout](#start-from-a-fresh-checkout)

The canonical local stack is defined in [`compose.yaml`](../compose.yaml). It
starts PostgreSQL, the Next.js app, a cleanup worker, Mailpit, and an on-demand
backup worker. The stack is intended for local/self-hosted evaluation; production
deployments should put the app behind HTTPS and configure external SMTP and
durable storage.

## Choose a deployment

| Environment    | Dependencies                                                               | Start here                                   |
| -------------- | -------------------------------------------------------------------------- | -------------------------------------------- |
| Local Compose  | Bundled PostgreSQL, private uploads, Mailpit                               | Start the stack below                        |
| Hosted Compose | Bundled PostgreSQL, durable volumes, external SMTP and trusted HTTPS proxy | Hosted settings                              |
| Managed Neon   | Direct operator connection and restricted runtime roles                    | [Neon database operations](NEON_DATABASE.md) |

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

The generated local `.env` explicitly uses `SESSION_COOKIE_SECURE=false` so the
app container (which runs with `NODE_ENV=production`) can authenticate over
local HTTP. Compose defaults this setting to `true` when it is omitted. Do not
carry the local override into a hosted deployment.

The administrator command runs a short-lived container with the database-owner
credentials and the requested admin credentials. Those admin credentials are
not passed to the long-running web container. Running it again for the same
administrator is an idempotent success; it refuses to promote an existing
student or create the first administrator after unrelated accounts exist.

## Manual environment setup

Copy `.env.template` to `.env` and set unique values for the database and
session secrets:

```text
DB_PASSWORD
DB_APP_PASSWORD
DB_CRON_PASSWORD
DB_BACKUP_PASSWORD
DB_ADMIN_ACTIONS_PASSWORD
JWT_SECRET
```

Generate secret values with a trusted local password generator or
`openssl rand -hex 32`. Do not reuse passwords between services.
Also set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` for the one-shot first-admin
operation.

```bash
cp .env.template .env
```

Use this path with a new environment file. The setup script also supports generating the file when it is absent.

## Services and image targets

| Service             | Purpose                                                                |
| ------------------- | ---------------------------------------------------------------------- |
| `db`                | PostgreSQL 17; initializes schemas and runtime roles on a fresh volume |
| `app`               | Next.js standalone production image (`runner` target)                  |
| `cron`              | Scheduled cleanup worker (`cron` target)                               |
| `backup`            | On-demand paired recovery backup (`backup` target; operations profile) |
| `admin-provisioner` | One-shot first-administrator provisioning (operations profile)         |
| `mailpit`           | Local SMTP sink and inbox UI                                           |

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
- The web process uses the shared `campusconnect_app_login`; cleanup and backup
  use separate restricted logins. These roles separate services, not students:
  API and server queries must enforce ownership using the verified session user
  ID. Never configure a deployed web process with `DB_OWNER`.
- A trusted HTTPS reverse proxy that forwards the original `Host` and
  sets `X-Forwarded-Proto` to the verified external scheme, strips
  client-supplied forwarded headers, and overwrites `X-CampusConnect-Client-IP`
  with the verified client address.

To verify a deployed session cookie, open browser DevTools > Application >
Storage > Cookies, select the HTTPS origin, and inspect `Secure`, `HttpOnly`,
`SameSite`, `Path`, and `Expires`/`Max-Age`. Do not copy, export, or paste the
Value column; it contains the session credential.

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
Hosted backup copies the encrypted archive to a private Google Drive folder. Backup and cleanup share a concurrency group. The early setup notes listed cleanup at 02:17 UTC and backup at 03:17 UTC. The December 2 rollback record instead lists native definitions of 02:17 UTC for backup and 03:47 UTC for cleanup. A cron definition alone does not establish that a job ran. See [scheduler evidence](SCHEDULER_EVIDENCE.md) for actual runs and [disaster recovery](DISASTER_RECOVERY.md) for keys, retention and restore.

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

## Native development

1. Install the exact lockfile dependencies:

   ```bash
   npm ci
   ```

2. Create a PostgreSQL 17 database and apply the numbered scripts in
   `database/init/` in order. Apply any pending scripts under
   `database/migrations/` afterward.
3. Create `.env.local` from `.env.template`, set `DB_HOST=localhost`, and
   configure the database, auth, mail, and upload-storage values for the local
   environment.
4. Start the app:

   ```bash
   npm run dev
   ```

## Hosted Compose startup sequence

Use the bundled Compose PostgreSQL service on the private Compose network and
persist both its `postgres_data` volume and the `private_uploads` volume.
Configure `APP_URL` to the canonical HTTPS origin, set
`SESSION_COOKIE_SECURE=true` and `EMAIL_CONFIRMATION_REQUIRED=true`, and supply
working external SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASS`, and a verified `SMTP_FROM`). Remote SMTP uses STARTTLS except on
port 465, which uses direct TLS; certificate verification remains enabled.

Place the app behind a trusted HTTPS proxy. Forward the original `Host` and
set `X-Forwarded-Proto` to the verified external scheme; strip
client-supplied forwarded headers and overwrite/sanitize
`X-CampusConnect-Client-IP` with the verified client IP. Do not expose the app
directly to untrusted clients.

With external SMTP configured, start without Mailpit:

```bash
docker compose -f compose.yaml up -d --build db
docker compose -f compose.yaml run --rm admin-provisioner
docker compose -f compose.yaml up -d --build app cron
```

Run the operator step before starting the app or exposing the proxy to students.
The app and cleanup worker recover using Compose's `unless-stopped` restart
policy. The `backup` job remains on-demand. External TLS PostgreSQL is not
supported by this Compose setup; use its bundled private-network database.

## Proxy identity and quota behavior

Anonymous authentication quotas trust only the validated
`X-CampusConnect-Client-IP` header. The edge or reverse proxy must strip any
client-supplied copy and overwrite it with the verified client IP. The app does
not fall back to `X-Forwarded-For` or `X-Real-IP`; production requests subject
to an IP quota with a missing or malformed trusted identity receive `503`.
Local development uses a fixed local-only bucket.

The bundled Compose topology has one app service bound to loopback and no
ingress proxy configuration. The header overwrite requirement is therefore an
external deployment assumption; verify the actual proxy configuration before
production traffic. Rate-limit counters are process-local, reset on restart,
and are not aggregated across replicas. This matches the documented
single-instance deployment, not a multi-replica deployment.

## Compose file history

The canonical stack uses `compose.yaml`. The retired `docker-compose.yml`, `docker-compose.dev.yml`, and `Dockerfile.dev` used older credential, storage, or runtime assumptions.

## Environment template

Key variables required in `.env`:

```env
# Database and session secrets
DB_PASSWORD=<unique-database-password>
DB_APP_PASSWORD=<unique-app-database-password>
DB_CRON_PASSWORD=<unique-cron-database-password>
DB_BACKUP_PASSWORD=<unique-backup-database-password>
DB_ADMIN_ACTIONS_PASSWORD=<unique-admin-actions-password>
JWT_SECRET=<unique-random-secret>

# One-time operator credentials; used only by admin-provisioner
ADMIN_EMAIL=<administrator-email>
ADMIN_PASSWORD=<unique-initial-admin-password>
```

[Local Compose template](../.env.template)

## Start from a fresh checkout

Clone the repository and enter its root before running setup.

```bash
git clone https://github.com/adityagupta000/resource_share.git
cd resource_share
```
