# Private object storage

CampusConnect keeps private-file metadata and SHA-256 checksums in PostgreSQL.
The authenticated `/api/files/{id}` route remains the only client-facing
download path; the bucket must not grant anonymous reads or website hosting.
Resource documents, lost-item images, profile pictures, and temporary objects
use the same private backend.

```mermaid
flowchart TD
    C["Browser"] --> R["Authenticated file route"]
    R --> M["Check PostgreSQL file metadata and access"]
    M --> L["Read local private volume"]
    M --> S["Read private S3 object"]
    L --> B["Stream response"]
    S --> B
```

## Local Compose

`UPLOAD_STORAGE_BACKEND=local` is the default and stores objects under
`UPLOAD_STORAGE_DIR` (the Compose default is `/app/data/uploads`). The `app`,
`cron`, and one-shot `backup` services share that volume. Existing local Compose
behavior does not require S3 credentials.

## S3-compatible backend

Set `UPLOAD_STORAGE_BACKEND=s3` and provide these server-side settings:

| Variable               | Purpose                                                 |
| ---------------------- | ------------------------------------------------------- |
| `S3_ENDPOINT`          | HTTPS service endpoint, without a bucket or path suffix |
| `S3_REGION`            | Region required by the object-storage service           |
| `S3_BUCKET`            | Private bucket name                                     |
| `S3_ACCESS_KEY_ID`     | Neon branch-scoped storage credential ID                |
| `S3_SECRET_ACCESS_KEY` | Secret for that credential                              |
| `S3_FORCE_PATH_STYLE`  | Optional; defaults to `true`                            |

For the local Windows checkout, keep these values in the ignored
`.env.neon-storage.local` file, not in source files or chat. Start Compose with
both env files so the storage settings override the base `.env` values:

```powershell
docker compose --env-file .env --env-file .env.neon-storage.local -f compose.yaml up -d --build app cron
```

The endpoint must be HTTPS except for a loopback development endpoint. Neon
storage credentials are scoped to a branch and its descendants, not to an
individual bucket. Neon currently provides `storage:read` and `storage:write`
scopes; `storage:write` includes reads, writes, deletes, and object listing.
The paired backup job needs object listing and reads. Do not use a credential
on a branch containing buckets or objects outside this disposable test scope.
For stronger isolation, use a separate disposable Neon project. Do not grant
public bucket access, object ACLs, bucket administration, or anonymous reads.
Local Compose passes the same configured credential to the app, cleanup worker,
and backup job. Hosted GitHub jobs should use separate branch-scoped
credentials: cleanup needs object deletion rights; backup needs object reads
only. Storage credentials are branch-scoped rather than bucket-scoped, so use
the disposable branch for these jobs.

Storage keys are restricted to generated objects under `resources/`,
`lost-items/`, and `profiles/`. Objects are streamed through the authenticated
application route; range requests are passed to object storage and invalid
ranges return `416`. The app stores the uploaded object's SHA-256 in
`file_assets`. The bucket is never addressed directly by browser code.

To move existing owner-scoped legacy files from local disk, run
`node scripts/migrate-private-uploads.js` with the legacy directory available
at `UPLOADS_ROOT` and the target backend configured. The migration verifies
the source path and checksum, stores the object before updating its database
reference, and compensates by deleting the object if the database transaction
fails. Keep the original legacy files until the migration is verified.

With the S3 backend, the hosted paired-backup command exports one PostgreSQL
snapshot and reads the `file_assets` inventory from that same snapshot. It
downloads only those object keys to temporary storage, verifies every object
against its stored SHA-256 and size, and writes the per-object inventory into
the manifest. If an object is deleted before it can be read, the backup fails
without publishing a complete set. Ensure the backup runner has temporary disk
space for the database and full object set, and keep the database archive,
object archive, and manifest together.

## Upload, attachment and deletion lifecycle

The browser calls `app/api/upload/route.ts` with multipart `file` and a
`type` of `resource`, `image` or `profile`. The route applies CSRF, live
authentication and an account upload quota before parsing/validation. Shared
constants in `lib/file-validation.ts` set the document limit to
50 × 1,024 × 1,024 = 52,428,800 bytes (50 MiB) and image limit to
10 × 1,024 × 1,024 = 10,485,760 bytes (10 MiB). These are configured maxima,
not typical object sizes. Empty, oversized, unsupported-extension and
signature/MIME-mismatched uploads are rejected before acceptance. Multipart
request overhead has a separate bound in the route; it is not extra file quota.

`uploadPrivateFile` in `lib/storage/local.ts` generates an object UUID and
sanitized filename under `resources/`, `lost-items/` or `profiles/`. The local
backend writes the final path with exclusive creation (`wx`); the S3 backend
uses PutObject through `scripts/private-object-storage.js`. After physical
creation the route inserts `file_assets` metadata with owner, purpose, size,
content type, SHA-256, `temporary` status and one-hour expiry. It returns the
asset ID and `/api/files/<id>` reference only after insertion succeeds.
Insertion failure attempts compensating physical deletion; deletion failure
is logged and cannot roll back the earlier storage operation.

Resource creation, lost-item posting/updating and profile-picture updating
select an owner-owned, unexpired, correctly purposed temporary asset
`FOR UPDATE`, then attach/activate it within the same database transaction.
Resource attachment stores `resource_id`, lost-item attachment `lost_item_id`,
and profile access checks the current profile reference. Replaced or deleted
assets are retired/queued; cleanup can retry deletion. PostgreSQL metadata
rollback does not undo a filesystem or S3 side effect.

`lib/storage/assets.ts#getAccessibleFileAsset` permits an unexpired temporary
asset only to its owner. Active resource files require a matching live
resource reference and are available to authenticated catalog users. Active
lost-item images require the matching item and an unexpired/no-expiry item,
or its owner. Active profile files require the current profile reference.
`pending_deletion` assets are not served. `app/api/files/[id]/route.ts` checks
the account and quota before streaming via `lib/storage/server.ts`; inaccessible
or unknown assets return 404. Range delivery uses 206 for a valid partial
response and 416 for an invalid range. Private/no-store headers limit browser
cache reuse; they do not stop an authorized user saving or redistributing bytes.
Legacy `/api/uploads/[...path]` is unavailable rather than a public fallback.

`scripts/private-file-storage.js#cleanupExpiredPrivateFiles` locks eligible
expired temporary/pending-deletion rows with `FOR UPDATE SKIP LOCKED` and
excludes live lost-item image references. Physical deletion happens before
metadata deletion/commit. A deletion error rolls back inventory changes;
retry tolerates an already absent local object. Account deletion can queue
unattached owned assets, but resource assets survive uploader deletion and
their owner reference becomes null. Foreign keys and the preservation trigger
are described in the [schema reference](ARCHITECTURE.md#database-catalog-reference).

## Residual untracked-object limitation

The sequence is object first, metadata second. Interruption in that window,
or metadata failure plus failed compensation, can leave bytes with no
`file_assets` row. A successful insert followed by a lost HTTP response is a
different case: its temporary row remains available to normal expiry cleanup.
No automatic orphan discovery or reconciliation is implemented. Metadata-led
cleanup and snapshot backup cannot discover or include untracked objects.

Evidence boundaries: four targeted mocked/local suites historically passed
38 tests and the separate real PostgreSQL private-upload suite passed 12.
Mocked insertion failures establish attempted compensation, not reliable
physical deletion under all failures. A synthetic child wrote 16 bytes, was
terminated before metadata insertion, and left zero inventory rows; normal
cleanup returned zero and retained those bytes. A separate direct metadata
insert after deleting its synthetic owner failed with SQLSTATE 23503. That
experiment did not invoke route compensation. Actual application-process
termination, physical compensation failure and S3 interruption semantics were
not reproduced. Production frequency, accumulated bytes and capacity impact
remain unknown. These historical local observations establish a failure window,
not a measured production incident rate.

Automatic age-based deletion was deferred: slow/in-flight uploads and incomplete
listing can make metadata absence unsafe. Metadata-first reservation would
need predetermined keys, a durable unreadable incomplete state, cleanup/write
coordination and compatible snapshot/restore handling, including mixed releases.
A database transaction held over an object write cannot make both systems atomic.

For a separately authorized operational investigation, first identify and
control every app, worker, deployment and external writer; drain them and
independently establish quiescence. Stopping one Compose project does not
establish global writer control. Obtain a consistent database inventory and
a complete paginated storage inventory without reading file contents. Verify
canonical roots/managed key forms and reject traversal, symlinks and unexpected
entries. Record enumeration errors and compare repeated inventories in
restricted evidence. Produce a read-only candidate report. Unknown writers,
missing pages or uncertain consistency make it provisional. Metadata absence
alone never authorizes deletion; destructive recovery needs a separate reviewed
procedure and approval. Revisit automation for measured storage growth,
confirmed accumulation, capacity incidents, repeated compensation failures,
enforceable coordination, or evidence justifying lifecycle/backup changes.

Tests: `tests/api/private-upload-failure.test.ts`,
`tests/api/private-file-route.test.ts`, `tests/lib/private-file-serving.test.ts`,
`tests/lib/private-file-storage.test.ts`,
`tests/integration/private-uploads-postgres.integration.test.ts`,
`tests/scripts/cleanup-service.test.ts`, and `tests/e2e/private-files.spec.ts`.
