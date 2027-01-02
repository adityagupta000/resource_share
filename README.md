# CampusConnect

CampusConnect is a self-hostable campus portal for sharing study materials, tracking personal assignments, recovering lost items, and sending feedback to staff. Students use one account across these workflows. Moderators review campus content, and administrators manage account access and inspect maintenance history.

[Product](#what-people-can-do) · [Screenshots](docs/PROJECT_SCREENSHOTS.md) · [Architecture](#how-the-application-is-built) · [Access controls](#who-can-see-or-change-data) · [Quick start](#run-it-locally) · [Operations](#backup-cleanup-and-recovery) · [Testing](#how-to-verify-a-change)

## What people can do

| Area                        | What the user does                                                                                                                                        | How it behaves                                                                                                                                                                                                                                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Study resources             | Upload notes, past papers, assignments, or books. Search by literal text across title, description, and subject; filter by category, semester, or branch. | Results are always newest first (created time descending, ID ascending for ties); there is no user-selectable resource sort. Students can preview PDFs, download files, and rate materials from 1–5. A database constraint prevents duplicate ratings, and a trigger recalculates the average when a rating changes. |
| Assignment tracker          | Create a personal task with a subject, due date, and priority.                                                                                            | Track progress from pending through in-progress to completed. Filter by status or sort by due date.                                                                                                                                                                                                                  |
| Lost & Found                | Post a missing or found item with a location and optional photo. Report a sighting or submit an ownership claim.                                          | The owner reviews claims. Each user can claim an item once, and each requester can send two messages after poster opening; poster replies are exempt from that count cap. Expired posts move into an archive.                                                                                                                                                                          |
| Feedback                    | Report a bug, request a feature, or raise an issue.                                                                                                       | Students can follow their own submissions. Staff can review the queue and resolve open or in-progress feedback.                                                                                                                                                                                                      |
| Profiles and administration | Maintain a profile and avatar. Staff use a role-specific dashboard.                                                                                       | Moderators get a limited user directory. Admins can change roles, suspend or restore access with a recorded reason, and review backup and cleanup history.                                                                                                                                                           |

[Feature reference](docs/FEATURES.md) · [Lost-item and claim lifecycle](docs/LOST_AND_FOUND.md) · [API reference](docs/API_DOCUMENTATION.md)

## How the application is built

CampusConnect runs the UI, server-rendered pages, and API handlers in one Next.js application. The web process serves interactive requests. Separate workers handle backup and cleanup so those operations have their own credentials and execution history.

### System map

The browser enters through Next.js. Read across each branch to see which service handles the request and where its data lives. The dotted connection reads workflow history for the admin dashboard.

```mermaid
flowchart LR
    Browser["Campus browser"] -->|"Pages and API requests"| App["Next.js App Router"]

    App -->|"Dashboard and forms"| Campus["Campus features"]
    App -->|"Sign-in and account management"| Identity["Auth and admin handlers"]
    App -->|"Upload and download"| Files["Private file handlers"]
    App -->|"Admin dashboard"| History["Maintenance History"]

    Campus -->|"User-scoped SQL"| DB[("PostgreSQL")]
    Identity -->|"Sessions and audited admin actions"| DB
    Files -->|"Owner, state and checksum"| DB
    Files -->|"Write or stream bytes"| Objects[("Private file storage")]
    Identity -->|"Confirmation and reset links"| Mail["SMTP service"]
    History -.->|"Read workflow runs"| GitHub["GitHub Actions API"]
```

PostgreSQL runs in Compose locally or on Neon in the hosted setup. Private file storage is a mounted volume or an S3-compatible bucket. Local email goes to Mailpit. The dashboard also links to recorded scheduler rollbacks in the runbook.

### Inside a protected request

A resource page and a write request share an identity check, then take different paths. Downloads have one more decision: the server checks access to the file before streaming any bytes to the browser.

```mermaid
flowchart LR
    User["Browser request"] --> Proxy["Proxy checks JWT signature and claims"]
    Proxy --> Page["Page or layout checks live session"]
    Proxy --> Route["Route applies its configured guards"]
    Page --> List["Query authorized rows and render page"]
    Route --> Write["Mutation checks identity, input and permissions"]
    Route --> File["Download checks session and asset access"]
    Write --> Commit["Commit database changes"]
    File --> Stream["Stream private file"]
```

| Application area                 | What the server checks or stores                                                                                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity                         | Password verification uses Argon2id. A protected request checks its session against PostgreSQL so sign-out, password reset, or suspension can revoke access.      |
| Resources and ratings            | The resource record refers to an owned file asset. Resource search is an escaped, case-insensitive substring query; a database trigger maintains average ratings. |
| Assignments and feedback         | Assignment queries use the signed-in owner. Feedback queries distinguish the submitter’s view from the staff review queue.                                        |
| Lost items, claims, and messages | The item, claimant, and owner determine who can review a claim or read its conversation. Database rules enforce claim and message limits.                         |
| Administration                   | A role change, suspension, or restoration goes through the dedicated account-action function. The database records the reason and audit event.                    |

### How maintenance connects

Local Compose and hosted GitHub Actions have separate entry points. The hosted paths below show what each job can do when its trigger and gates permit it to run. A configured schedule alone is insufficient evidence that a job executed.

```mermaid
flowchart TD
    subgraph Hosted["Hosted maintenance"]
        Trigger["GitHub schedule, operator dispatch or Cloudflare Worker"] --> Gate["Workflow conditions and scheduler gates"]
        Gate --> Backup["Backup · restricted login"]
        Gate --> Cleanup["Cleanup · restricted login"]
        Gate --> Fresh["Freshness · inspect backup pair"]
        Backup -->|"Dump and file inventory at one snapshot"| DB["Neon PostgreSQL"]
        Backup -->|"Read and verify referenced files"| Objects["Private object storage"]
        Backup -->|"Publish encrypted archive and checksum"| Drive["Private Google Drive folder"]
        Fresh -->|"Read pair metadata"| Drive
        Cleanup -->|"Archive eligible rows"| DB
        Cleanup -->|"Remove eligible queued files"| Objects
    end
```

In local Compose, the `cron` service handles cleanup. The on-demand backup script pauses running writers, pairs the PostgreSQL dump with the upload archive, and saves both in the project’s backup volume. Restoring data uses an isolated target. Rolling back the scheduler restores the Worker configuration.

| Layer              | Technology                                                               | Where to look                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Interface          | React, TypeScript, Tailwind CSS v4, and shadcn/ui                        | `app/(dashboard)/` contains pages; `components/` contains shared UI.                                                                                                          |
| Application server | Next.js 16 App Router on Node.js 22.13+                                  | `app/api/` contains HTTP handlers; `lib/` holds authentication, database, storage, and validation logic.                                                                      |
| Data and search    | PostgreSQL with parameterized SQL through `pg`; escaped ILIKE catalog search; existing indexes | `database/init/` defines the initial schema and roles. `database/migrations/` carries changes into existing installations.                                                    |
| Operations         | Docker Compose, operator scripts, and GitHub Actions                     | `compose.yaml` describes the local services. `scripts/`, `.github/workflows/`, and `external-scheduler/` cover operator commands, hosted jobs, and the scheduler integration. |

**Follow one upload.** A student submits a document through the upload route. The handler checks the session, quota, and file, writes its bytes to private storage, and records its owner and checksum in `file_assets`. When the student publishes the resource, a transaction checks the asset’s owner and state. Readers subsequently request the file through `/api/files/{id}`, where the application can enforce access before streaming it. This split is also why recovery needs both the database and the files.

[Architecture and data flows](docs/ARCHITECTURE.md) · [Technology stack](docs/TECHNOLOGY_STACK.md) · [Repository inventory](docs/REPOSITORY_INVENTORY.md) · [Storage configuration](docs/PRIVATE_OBJECT_STORAGE.md)

## Who can see or change data

| Boundary              | Enforcement                                                                                                                                                                                                                                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and sessions | Passwords use Argon2id. The proxy checks JWT signatures and claims; protected handlers check the live PostgreSQL session. Fixed expiry defaults to 30 days. Password reset revokes existing sessions.                                                                                                                                  |
| Student data          | Handlers use the verified user ID in ownership or participant checks for assignments, feedback, files, and claim conversations. The web application shares a restricted database login, so per-student isolation depends on those application checks.                                                                                  |
| Staff actions         | Admins and moderators use a separate action password for privileged changes; admin account changes use a dedicated database login and audited function. Routine backups omit action-password credentials, so active staff must re-enroll after restore. Suspension revokes sessions; the last usable admin is protected from demotion. |
| Request protection    | Selected mutations require a double-submit CSRF token. Authentication endpoints have rate limits. Hosted deployments rely on a trusted ingress to supply the verified client IP for anonymous quotas.                                                                                                                                  |
| Audit visibility      | Admins and moderators see different projections of recorded security events. Maintenance History is an admin-only view of operational runs and recorded rollbacks.                                                                                                                                                                     |

[Security controls and route exceptions](docs/SECURITY.md) · [Security verification procedures](docs/SECURITY_TESTING.md)

## Run it locally

From the repository root with Docker Engine and Compose v2 available:

1. Run `bash setup.sh` on Linux or macOS, or `setup.bat` on Windows. On a fresh checkout, setup generates local database and session secrets.
2. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the local `.env`. Before opening student signup, provision the first administrator:

   ```bash
   docker compose -f compose.yaml run --rm admin-provisioner
   ```

3. Open the [application](http://localhost:3000). Open [Mailpit](http://localhost:8025) to read local confirmation and reset emails.

| Environment      | Application and database                                                                                                                                          | Files and mail                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Local Compose    | Next.js app, bundled PostgreSQL 17, cleanup worker, and on-demand backup service                                                                                  | Shared private upload volume and Mailpit                                                         |
| Hosted Compose   | Single app instance behind a trusted HTTPS proxy; bundled PostgreSQL on the private Compose network                                                               | Persistent uploads and database volumes; external SMTP                                           |
| Render with Neon | Render runs the web app. Normal app queries use Neon’s pooled endpoint; migrations, verification, and backup use the direct endpoint with purpose-specific roles. | Private S3-compatible storage and external SMTP; server-side credentials are scoped by function. |

[Docker, native development, and HTTPS setup](docs/DOCKER_GUIDE.md) · [Neon roles and migration procedure](docs/NEON_DATABASE.md)

## Backup, cleanup, and recovery

A hosted backup starts with a single PostgreSQL snapshot. That snapshot determines both the database dump and the list of files the backup must contain.

```mermaid
flowchart TD
    Snapshot["Read-only PostgreSQL snapshot"] --> Dump["Dump database at snapshot"]
    Snapshot --> List["Read file inventory at snapshot"]
    List --> Verify["Read objects and verify size and SHA-256"]
    Verify --> Pair["Package dump, files and manifest"]
    Dump --> Pair
    Pair --> Store["Encrypt with age and copy archive plus checksum to Drive"]
```

| Operation          | What happens                                                                                                                                                                      | How to interpret the evidence                                                                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backup             | Local Compose pauses writers for a paired backup. Hosted backup verifies the objects referenced by its snapshot before publishing a pair.                                         | On December 2, 2026, a Cloudflare timer was correlated with GitHub backup run `46903356910`. The archive and sidecar checksums matched.                                            |
| Cleanup            | The local Compose worker runs daily at 02:00 UTC, archives expired items, and handles queued private files. Hosted cleanup follows its own eligibility rules and scheduler gates. | A skipped workflow is visible in Maintenance History. It establishes that the job was skipped; it gives no count of records or files cleaned. Audit-log purge has a separate gate. |
| Scheduler rollback | An operator restores the prior Worker version, cron settings, and scheduler mode after a cutover or test.                                                                         | The December 2 record identifies the restored Worker and settings. This rollback changed scheduling configuration.                                                                 |
| Data restore       | An operator restores a backup into an isolated target and checks database state and file access.                                                                                  | The timed restore record identifies the tested archive and the checks performed on the recovered data.                                                                             |

Admin Maintenance History defaults to a date-relative 30-day chart. Live summary cards and run-history tables use the latest 10 runs returned per workflow; chart buckets outside established coverage are shown as unknown. Choosing another chart range uses the existing paginated timeline endpoint, whose page limit can still leave coverage incomplete. Preview accounts see fictional date-relative activity and make no GitHub requests. Success, failure, skipped, and cancelled outcomes are kept distinct. The recorded scheduler runs below are historical observations, not proof of current hosted settings or execution; see [current repository workflow configuration](docs/DISASTER_RECOVERY.md#current-repository-workflow-configuration).

[Backup and key handling](docs/DISASTER_RECOVERY.md) · [Restore evidence](docs/RESTORE_EVIDENCE.md) · [Scheduler and rollback records](docs/SCHEDULER_EVIDENCE.md) · [Cleanup policy](docs/CLEANUP_POLICY.md)

## How to verify a change

| Question                                         | Check                                                                             | What the result covers                                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Does the change typecheck and build?             | `npm run typecheck` · `npm run lint` · `npm run build`                            | Types, lint rules, and the production-mode build for the checkout                                                  |
| Do the application and auth tests pass?          | `npm run test:ci` · `npm run test:auth-runtime`                                   | Jest suites and runtime-specific authentication checks. Read the run summary for executed and skipped suites.      |
| Do SQL grants and transactions behave correctly? | Disposable PostgreSQL integration suites                                          | Real migrations, role permissions, and database behavior for the tested revision                                   |
| Does a user journey work in a browser?           | `npm run test:e2e`; on Windows with Docker Desktop, `npm run test:e2e:disposable` | Chromium against a configured app and database. The disposable runner also provisions private uploads and Mailpit. |
| Is a release working on the hosted service?      | Match the deployed SHA to its CI run, then inspect the production smoke result.   | CI, deployment, and a production smoke check each establish a different part of release readiness.                 |

[Testing commands and prerequisites](docs/TESTING_FRAMEWORK.md) · [Performance targets and measured results](docs/LOAD_TESTING_PERFORMANCE.md)

## Prerequisites and development

Use Node.js >=22.13.0 and npm >=10 (`package.json`), Git, and Docker Engine
with Compose for the local database or disposable browser stack. Native
development additionally needs the compiler tooling required by `argon2`.
The lockfile resolves Next.js 16.5.2 and React 19.3.1; see the
[stack reference](docs/TECHNOLOGY_STACK.md) for exact dependency versions.

For Windows PowerShell, from a fresh clone:

```powershell
git clone https://github.com/adityagupta000/resource_share.git
Set-Location resource_share
npm ci
node scripts/generate-secrets.js --output-file .env
docker compose --env-file .env -f compose.yaml up -d --build db mailpit app cron
```

The generator refuses to overwrite an existing file. Review local `.env`
settings privately; never commit it. PostgreSQL initialization and sorted
forward migrations run automatically before readiness. The production-mode
app container requires a verified client-identity header for public auth
quotas; loopback alone does not supply one. For manual local sign-in use a
trusted local test proxy that overwrites `X-CampusConnect-Client-IP`, or use
native `npm run dev` with a configured local database (development fallback).
The disposable browser runner supplies synthetic identities itself. The
[Docker guide](docs/DOCKER_GUIDE.md) explains these distinct paths.

Provision the initial admin before student signup using the documented
one-shot provisioner. Enroll a separate staff action password through the
[masked operator CLI](docs/security/staff-action-passwords.md) before privileged
changes. Merely signing in as an admin does not create that credential.

## Documentation reading order

| Read for                                                     | Canonical documentation                                                                                                                |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Supported features, pages and components                     | [Features](docs/FEATURES.md), [Lost & Found](docs/LOST_AND_FOUND.md)                                                                   |
| Architecture, trust boundaries and complete schema reference | [Architecture](docs/ARCHITECTURE.md), [database operations](docs/NEON_DATABASE.md)                                                     |
| Implemented methods, input and response contracts            | [API](docs/API_DOCUMENTATION.md)                                                                                                       |
| Authentication, quotas, authorization and verification       | [Security](docs/SECURITY.md), [security tests](docs/SECURITY_TESTING.md), [staff credentials](docs/security/staff-action-passwords.md) |
| Files, expiry, attachment, cleanup and residual orphan risk  | [Private storage](docs/PRIVATE_OBJECT_STORAGE.md), [cleanup](docs/CLEANUP_POLICY.md)                                                   |
| Setup, images, cache reuse and local isolation               | [Docker](docs/DOCKER_GUIDE.md)                                                                                                         |
| Commands, every test file, fixtures and coverage             | [Testing](docs/TESTING_FRAMEWORK.md), [test-file inventory](tests/README.md)                                                           |
| Measured performance, raw samples and reproduction           | [Performance](docs/LOAD_TESTING_PERFORMANCE.md)                                                                                        |
| Backup consistency, encryption and isolated recovery         | [Disaster recovery](docs/DISASTER_RECOVERY.md), [restore records](docs/RESTORE_EVIDENCE.md)                                            |
| Scheduling configuration and dated operational observations  | [External scheduler](external-scheduler/README.md), [scheduler evidence](docs/SCHEDULER_EVIDENCE.md)                                   |
| Repository, dependency versions and images                   | [Inventory](docs/REPOSITORY_INVENTORY.md), [stack](docs/TECHNOLOGY_STACK.md), [screenshots](docs/PROJECT_SCREENSHOTS.md)               |
| Older bounded validation results                             | [Historical runtime report](runtime-validation-report.md)                                                                              |

## Established limitations

Rate limits are process-local: restart resets counters and replicas have
independent quotas. Live replica count and ingress header replacement/private
access restrictions have not been independently verified. Uploads write bytes
before metadata; interruption or failed compensation can leave an untracked
object, with no automatic orphan reconciliation. Search indexes were retained
after synthetic tradeoff measurements; production catalog size, traffic mix
and capacity remain unverified. Historical skipped freshness jobs do not
establish current backup freshness. Browser history includes unexplained
failures and Jest shutdown warnings; later passing runs do not establish every
earlier cause. Tests and local measurements are bounded evidence, not proof of
production behavior.
