# Getting Started

## Requirements

- Docker Engine with Docker Compose v2 (recommended), or
- Node.js 22.13+, npm 10+, and PostgreSQL 17 for local development

## Run the local Compose stack

Copy `.env.template` to `.env` and set unique values for the database and
session secrets:

```text
DB_PASSWORD
DB_APP_PASSWORD
DB_CRON_PASSWORD
DB_BACKUP_PASSWORD
JWT_SECRET
```

Generate secret values with a trusted local password generator or
`openssl rand -hex 32`. Do not reuse passwords between services.
Also set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` for the one-shot first-admin
operation.

Start and check the stack:

```bash
bash setup.sh
docker compose -f compose.yaml run --rm admin-provisioner
```

The app is at `http://localhost:3000`; the local Mailpit inbox is at
`http://localhost:8025`. Postgres initializes the schema and runtime roles on a
fresh data volume. On Windows, run `setup.bat` in place of `bash setup.sh`.
Provision the first administrator before student signup. Repeating the command
for that same admin is safe; it will not silently promote a student.

## Run locally without Docker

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

## Hosted single-instance deployment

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

## File storage

New uploads use private filesystem storage and authenticated `/api/files/...`
routes. In Compose, the storage directory is backed by the `private_uploads`
volume. Keep this volume in the same backup and recovery plan as PostgreSQL.
Supabase settings are only relevant to cleanup of files created by older
deployments.

## Next steps

- [Architecture](ARCHITECTURE.md)
- [API Documentation](API_DOCUMENTATION.md)
- [Security](SECURITY.md)
- [Docker Guide](DOCKER_GUIDE.md)
- [Testing](TESTING_FRAMEWORK.md)
- [Neon database operations](NEON_DATABASE.md)
