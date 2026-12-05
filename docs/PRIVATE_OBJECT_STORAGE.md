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
