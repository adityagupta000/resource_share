# Neon database operations

This procedure is for the hosted Neon database only. Keep the existing local
Docker Compose database workflow unchanged. Use a disposable Neon branch for
isolated database checks; never point these commands at a branch containing data you need.

## Connection settings

Create `.env.neon.local` in the repository root. It is ignored by Git. Keep the
file on this machine and do not send its contents in chat or commit it.
This is the operator-only file; it contains the owner password and must never
be supplied to the web process.

Set these variables:

- `DATABASE_URL`: the pooled Neon endpoint URL, without username or password.
  Keep the pooler hostname containing `-pooler`; retain its database name and
  `sslmode=require` query parameter. The app supplies `DB_APP_USER` and
  `DB_APP_PASSWORD` separately and verifies the server certificate.
- `DATABASE_DIRECT_URL`: the direct Neon endpoint URL, without username or
  password. Use `sslmode=verify-full`.
- `DB_OWNER` and `DB_OWNER_PASSWORD`: the Neon project owner role name and
  password. These are for one-shot operator commands, never the web app.
- `DB_APP_USER=campusconnect_app_login` and `DB_APP_PASSWORD`: restricted web
  application login created by the migration. Role passwords must each be at
  least 32 characters.
- `DB_CRON_USER=campusconnect_cron_login` and `DB_CRON_PASSWORD`: cleanup
  login created by the migration.
- `DB_BACKUP_USER=campusconnect_backup_login` and `DB_BACKUP_PASSWORD`:
  read-only backup login created by the migration.
- `DB_ADMIN_ACTIONS_USER=campusconnect_admin_actions_login` and
  `DB_ADMIN_ACTIONS_PASSWORD`: dedicated web-process credential that can execute
  only the audited administrator-action function. It has no direct table
  privileges; the shared app login cannot execute the function or write role
  and suspension state.
  The backup login has `SELECT` access to `auth.account_access` so suspension
  state is included in backups; it cannot modify that table or execute
  administrator actions. The admin-actions login name is fixed as
  `campusconnect_admin_actions_login`.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `ADMIN_NAME`: credentials for
  the one-shot first-admin provisioner. Do not reuse the Neon owner password.

The pooled URL must not contain credentials: this prevents the Neon owner
password from entering the web process. The shared app pool uses only the
restricted application login; administrator actions use the separate
function-only login. Migrations and operator scripts use the direct endpoint
and provide role credentials separately.
These are shared service identities, not per-student database identities.
`auth.uid()` remains a NULL-returning compatibility stub, and per-student
authorization must be enforced by server-side queries using the validated
session user ID. RLS policies for the app role are permissive and do not provide
student-to-student row isolation. See
[Security](SECURITY.md#postgresql-roles-rls-and-student-data-boundaries) for
the exact boundary and representative ownership tests.
The operator command also checks that the direct and pooled hostnames belong to
the same Neon endpoint and branch before it connects.
Node `pg` verifies certificates with `rejectUnauthorized: true`; the
`psql`/`pg_dump` tools require `sslmode=verify-full` on the direct URL. The
operator and backup images use PostgreSQL 18 clients (the Neon Free project
created for this check runs PostgreSQL 18) and include system CA bundles for
hostname-verified TLS.

For the local web login/session check, use a separate ignored
`.env.neon-app.local` containing only `NODE_ENV`, `PORT`, `APP_URL`,
`DATABASE_URL`, `DB_APP_USER`, `DB_APP_PASSWORD`,
`DB_ADMIN_ACTIONS_USER`, `DB_ADMIN_ACTIONS_PASSWORD`, `JWT_SECRET`, `JWT_EXPIRY`,
`SESSION_COOKIE_SECURE`, `SESSION_COOKIE_SAMESITE`, and
`EMAIL_CONFIRMATION_REQUIRED`. Copy only the credential-free pooled endpoint
and role-specific passwords into this runtime file; never load
`DB_OWNER_PASSWORD` or the whole `.env.neon.local` into the web process. The
admin-actions credential is required only for the audited role/suspension
actions and remains restricted to its database function. The local test uses HTTP loopback and therefore a
test-only `SESSION_COOKIE_SECURE=false`; it is not a hosted cookie setting.

## Commands

Run one operation at a time from the repository root, with Docker available:

1. Apply the numbered initialization SQL and then pending forward migrations:

   ```powershell
   npm run db:migrate:neon
   ```

   The command builds a small PostgreSQL operator image with trusted system CAs,
   then uses `psql` so repository directives such as `\getenv`, `\if`, `\gexec`,
   and `\ir` execute unchanged.
   It applies `database/init/01` through `08` in lexical order, then sorted
   migration files except `*.down.sql`. The role migration sources
   `database/init/09_runtime_roles.sql`. A filename is recorded only after its
   SQL completes successfully; a completed file is skipped on a repeat run.
   Readiness is set only after every forward migration succeeds.

2. Verify the app, cleanup, and backup roles using actual role logins:

   ```powershell
   npm run db:verify:neon
   ```

   This checks role attributes, required grants, denied writes, the allowed
   cleanup operation, and a direct schema-only dump using the read-only backup
   role. It also verifies read-only access to suspension state, denial of
   administrator actions, and the `auth.uid()` stub. The stub returns `NULL`;
   it does not identify a web user. The cron login has `auth` schema usage only
   to call its granted session-cleanup function; it has no direct auth-table
   access.
   Server-side application queries must continue to apply their own verified
   user-ID filters. The current database role policies intentionally grant the
   app role broad table access, so they are not a replacement for application
   authorization.

3. Provision the first administrator after migration:

   ```powershell
   npm run db:admin:neon
   ```

   The command connects directly as `DB_OWNER`, hashes the password with
   Argon2id, and refuses to create/promote an administrator if an unrelated
   account already exists. Re-running for the same admin makes no change.

## Failure and repeat-run handling

The migration command stops on the first `psql` error and leaves migration
readiness false. Successful files are tracked in
`public.campusconnect_schema_migrations`; the next run skips them and retries
the first unrecorded file. Review the failing SQL and database state before
retrying a failed forward migration.

If initial schema bootstrap fails partway through, do not reset or reinitialize
the project’s main branch. Recreate a fresh disposable branch, update the
credential-free URLs in `.env.neon.local`, and run the migration there. Never
delete or overwrite a branch containing data you need.

The role checks intentionally test `auth.uid()` as `NULL` under the login roles.
For the app role, a query filtered with `id = auth.uid()` therefore returns no
rows; the server must use the authenticated user ID explicitly. The verifier
also confirms that cleanup cannot update resources or read profiles, backup is
read-only, and the app cannot change `profiles.role` or create database roles.

## Session token digest migration

The migration `database/migrations/20261211_auth_session_token_digests.up.sql`
converts every stored session JWT to a lowercase SHA-256 hex digest in place.
It preserves session IDs, expiry times, and dependent
`public.resource_view_sessions` rows. The new constraint rejects anything
other than a lowercase 64-character digest. Browser cookies and JWT signature
verification remain unchanged; the app hashes the presented cookie value only
when it queries `auth.sessions`.

This migration is not compatible with old application instances, which query
or write raw JWTs. Do not use a rolling or overlapping deployment:

1. Drain traffic and stop every old application instance.
2. With traffic still drained, apply pending migrations using the normal
   operator workflow:

   ```powershell
   npm run db:migrate:neon
   ```

3. Verify the app role and backup roles with the hosted-role verifier:

   ```powershell
   npm run db:verify:neon
   ```

4. Deploy the application commit that hashes session tokens for inserts,
   authentication lookups, sign-out, and resource-view checks.
5. Before reopening traffic, use a browser holding a session issued before
   the migration to request a protected page or `/api/auth/session`. Confirm
   that it still authenticates, then verify a repeated resource view does not
   increment the counter again. Do not copy the cookie value into a log or
   report.
6. Reopen traffic only after those checks pass.

The migration is intentionally forward-only: the original bearer tokens
cannot be reconstructed from their digests. To roll back to an old application
release, keep traffic drained and stop all digest-aware instances. As the
database owner, invalidate all sessions and remove the format constraint
before deploying the old code:

```sql
BEGIN;
DELETE FROM auth.sessions;
ALTER TABLE auth.sessions
  DROP CONSTRAINT IF EXISTS auth_sessions_token_sha256_hex;
COMMIT;
```

Deleting sessions cascades to their `public.resource_view_sessions` rows.
Resource view totals are not decremented, but the per-session deduplication
records are lost; users who sign in again can therefore add views under their
new sessions. All users must sign in again after rollback. Do not reopen
traffic until the old release is deployed and verified.

## Administrator account actions rollout

The role-change, suspension, and restoration feature requires
`database/migrations/20261203_admin_account_actions.sql`. It adds
`auth.account_access` and a security-definer function owned by `DB_OWNER`.
The function records an audit event and atomically updates the role or
suspension state; suspension also revokes all target sessions. It rechecks the
actor's confirmed, usable administrator status inside the transaction and
prevents self-demotion/self-suspension and removal of the last other usable
administrator.

The forward migration
`database/migrations/20261203_admin_account_actions_backup_read.sql` grants
the existing `campusconnect_backup` role read-only access to
`auth.account_access`. This supports databases where the original
admin-actions migration was already recorded before backup access was added;
`npm run db:migrate:neon` applies it without replaying the recorded migration.

The migration provisions the fixed `campusconnect_admin_actions` NOLOGIN role
and `campusconnect_admin_actions_login` login. The login inherits only function
execution through the group role. It receives no direct table or sequence
privileges. The shared `campusconnect_app` role can read suspension state but
cannot update it, update `profiles.role`, or execute the privileged function.
Existing profile-field update grants are preserved.

The read-only backup role also has `SELECT` on `auth.account_access`, ensuring
suspension state is present in database backups and available after restore.
It receives no write privileges on that table and cannot execute the
administrator-action function.

For an approved production rollout:

1. Confirm the Neon production branch and database in both credential-free
   `DATABASE_DIRECT_URL` and pooled `DATABASE_URL`; the operator checks that
   they identify the same branch and database. Do not copy owner credentials
   into Render.
2. Generate a unique password of at least 32 characters. Put the same
   `DB_ADMIN_ACTIONS_PASSWORD` in the ignored `.env.neon.local` and the existing
   Render service's environment settings. Do not put it in a log or chat.
3. Apply the migration from the repository root with:

   ```powershell
   npm run db:migrate:neon
   ```

   This invokes the real operator workflow, which applies pending migrations
   against the direct Neon endpoint and records the migration only after it
   succeeds. It does not create test accounts or change existing account roles.

4. Verify the app, cron, backup, and administrator-action logins against that
   same branch:

   ```powershell
   npm run db:verify:neon
   ```

   The verifier checks the shared app login cannot execute the action function
   or directly write role/suspension state, and that the dedicated login can
   execute the guarded function but cannot write the underlying tables.

5. In Render, set the new `DB_ADMIN_ACTIONS_PASSWORD` value before deploying
   the reviewed commit. Keep the existing `DATABASE_URL` credential-free pooled
   endpoint, `DB_APP_USER=campusconnect_app_login`, and `DB_APP_PASSWORD` intact.
   The application reads `DB_ADMIN_ACTIONS_PASSWORD`; its dedicated login name
   is fixed, not a Render setting. Deploy the reviewed commit and confirm the
   deployed commit SHA in the Render deployment details before testing the
   admin page. Do not perform live role or suspension actions without separate
   approval.

The migration is additive and has no automatic down migration. An older app
release continues to use its existing auth, profile, and session tables after
the migration; supported profile-field updates remain granted. The older code
does not understand `auth.account_access`, however, so rolling back the app
while suspended accounts remain would disable the new sign-in/session checks.
Before an app rollback, use the new release to restore suspended accounts and
confirm no suspensions remain, or keep a compatible release running. Do not
drop the table, function, roles, or audit rows as part of rollback. Retain the
password setting until the reviewed application release is restored.

## Initialization and migration inventory

Local PostgreSQL 17 is selected by `compose.yaml`; the hosted operations image carries PostgreSQL 18 client tools. The historical Neon PostgreSQL 18 observation does not establish every live branch version. `database/postgres-entrypoint.sh` runs fresh ordered init scripts through the official image, then lexically sorted `*.sql` migrations excluding `*.down.sql`. Successful filenames are recorded only after execution in `public.campusconnect_schema_migrations`; `campusconnect_migration_state.ready` remains false until completion. Existing volumes apply unrecorded forward files at startup. This is file-level tracking, not a whole-directory atomic migration or checksum drift detector. Inspect partial SQL effects before retrying an unrecorded failed file.

The current forward inventory, discovered from tracked paths and independently matched to the fresh database, is:

- [20261125_phase03_runtime_roles.up.sql](../database/migrations/20261125_phase03_runtime_roles.up.sql)
- [20261125_phase03_secure_definer_search_paths.sql](../database/migrations/20261125_phase03_secure_definer_search_paths.sql)
- [20261126_phase04_profile_trigger.sql](../database/migrations/20261126_phase04_profile_trigger.sql)
- [20261126_phase07_approved_claim_guard.sql](../database/migrations/20261126_phase07_approved_claim_guard.sql)
- [20261126_phase07_claim_lock.sql](../database/migrations/20261126_phase07_claim_lock.sql)
- [20261126_phase07_message_limit_lock.sql](../database/migrations/20261126_phase07_message_limit_lock.sql)
- [20261127_phase1_lost_item_visibility_cleanup.up.sql](../database/migrations/20261127_phase1_lost_item_visibility_cleanup.up.sql)
- [20261127_phase4_single_cleanup_scheduler.up.sql](../database/migrations/20261127_phase4_single_cleanup_scheduler.up.sql)
- [20261130_phase08_backfill_orphan_profiles.sql](../database/migrations/20261130_phase08_backfill_orphan_profiles.sql)
- [20261130_phase09_preserve_resources_on_account_delete.sql](../database/migrations/20261130_phase09_preserve_resources_on_account_delete.sql)
- [20261201_phase10_single_cleanup_owner.up.sql](../database/migrations/20261201_phase10_single_cleanup_owner.up.sql)
- [20261202_auth_email_apostrophe.sql](../database/migrations/20261202_auth_email_apostrophe.sql)
- [20261202_phase07_claim_message_state.sql](../database/migrations/20261202_phase07_claim_message_state.sql)
- [20261203_admin_account_actions.sql](../database/migrations/20261203_admin_account_actions.sql)
- [20261203_admin_account_actions_backup_read.sql](../database/migrations/20261203_admin_account_actions_backup_read.sql)
- [20261204_staff_action_passwords.sql](../database/migrations/20261204_staff_action_passwords.sql)
- [20261206_phase07_claim_conversation_opening.sql](../database/migrations/20261206_phase07_claim_conversation_opening.sql)
- [20261208_resource_view_session_dedup.up.sql](../database/migrations/20261208_resource_view_session_dedup.up.sql)
- [20261211_auth_session_token_digests.up.sql](../database/migrations/20261211_auth_session_token_digests.up.sql)

There are 19 forward records at this source revision, not a version-independent requirement. Nine ordered init files are under `database/init/`. `scripts/hosted-db-operator.sh` initializes 01–08 and uses the role migration to source 09; the local fresh image also runs 09 directly before idempotent role migration application. Both execute the forward inventory and set readiness. Fresh-versus-upgrade parity beyond the tested initialization/legacy transition cases is not exhaustively proven for every historical database state. Never edit already deployed migrations to change documented behavior.

The complete [catalog reference](ARCHITECTURE.md#database-catalog-reference) records each column/default/nullability, constraint, index, trigger and application function. The connection/transaction model is in [Architecture](ARCHITECTURE.md#component-and-execution-boundaries); service privileges and the shared-login RLS limitation are in [Security](SECURITY.md#postgresql-roles-rls-and-student-data-boundaries). For local verification use the disposable procedure in [Testing](TESTING_FRAMEWORK.md), not hosted operator commands.
