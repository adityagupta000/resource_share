# API Documentation

- [Authentication Endpoints](#authentication-endpoints) · [Resources Endpoints](#resources-endpoints) · [Assignments Endpoints](#assignments-endpoints)
- [Lost Items Endpoints](#lost-items-endpoints) · [Claims Endpoints](#claims-endpoints) · [Feedback Endpoints](#feedback-endpoints)
- [Upload Endpoint](#upload-endpoint) · [Admin Endpoints](#admin-endpoints) · [Health Endpoint](#health-endpoint)
- [Error Responses](#error-responses)

> RESTful API reference for CampusConnect

**Base URL:** `http://localhost:3000/api` (development) / `https://your-domain.edu/api` (production)

**Authentication:** Protected handlers use the JWT in the `httpOnly`
`campusconnect_session` cookie and check the live database session where
required. Public auth and health handlers have their own route-specific
requirements.

**CSRF:** Only routes wrapped with `withCSRFProtection()` enforce a token on
mutations. The client sends the readable `csrf_token_value` cookie as
`x-csrf-token`; the route compares it with the HttpOnly `csrf_token` cookie.
The proxy provisions cookies but does not validate mutation headers. See
[SECURITY.md](SECURITY.md#api-security) for public-route and handler-order
examples.

**Response format:** JSON — `{ success: true, data: ... }` or `{ error: "message" }`

---

## Authentication Endpoints

### POST /api/auth/signup

Create a new user account. Rate limited: 3 per hour per IP.

**Request:**

```json
{
  "email": "student@example.com",
  "password": "SecurePassword123!",
  "name": "Jane Doe",
  "roll_number": "CSE2024001",
  "semester": 3,
  "branch": "CSE"
}
```

**Response 201:**

```json
{
  "success": true,
  "message": "Account created! Please check your email to confirm your account before signing in.",
  "user": { "id": "uuid", "email": "student@example.com" },
  "requires_confirmation": true
}
```

**Notes:** Email confirmation is required before login
(`EMAIL_CONFIRMATION_REQUIRED=true`) and verifies access to the supplied
mailbox only. Registration accepts any address supported by signup validation;
it does not verify campus affiliation.

Duplicate email or roll-number conflicts return `409` with a generic error.
This helps users correct an account conflict but reveals that one of those
values is already registered. The current contract is preserved; changing to an
enumeration-resistant success response would hide whether signup succeeded and
requires a separate UX/product decision.

---

### POST /api/auth/signin

Authenticate and create a session. Rate limited: 5 per 15 minutes per IP.

**Request:**

```json
{
  "email": "student@example.com",
  "password": "SecurePassword123!"
}
```

**Response 200:** Sets `campusconnect_session` httpOnly cookie.

```json
{
  "success": true,
  "user": {
    "id": "uuid",
    "email": "student@example.com"
  },
  "message": "Login successful"
}
```

**Response 401:** `{ "error": "Invalid email or password" }` for both an
unknown address and an incorrect password.

**Response 403:** `{ "error": "Email confirmation required", "resend_available": true }`
only after the supplied password is verified for an unconfirmed account. This
is an intentional recovery affordance and reveals confirmation state only to
someone who also knows the correct password.

---

### POST /api/auth/signout

Destroy session. Deletes the `auth.sessions` row and clears the cookie.

**Response 200:** `{ "success": true }`

---

### GET /api/auth/session

Returns current session user. Does not refresh the session.

The response retains the legacy `reputation_score` number-or-null field for
compatibility. No scoring policy or automatic score updates are implemented;
a value of `0` is the database default, not an earned score. Clients should not
present this field as a rating or reputation measure. The same legacy field is
returned by `GET /api/lost-items/[id]` and within the profile returned by
`PATCH /api/profile`.

**Response 200:**

```json
{
  "user": { "id": "uuid", "email": "...", "role": "student" }
}
```

**Response 401:** `{ "error": "No active session" }`

---

## User Management

### PUT /api/admin/users/{id}

Change a user's role or suspend/restore account access. Admin-only, authenticated,
CSRF-protected, and rate limited. Moderators and students cannot use this
endpoint. Every action requires a 1–500 character reason and is recorded in
`security_audit_log`.

Change a role:

```json
{
  "role": "moderator",
  "reason": "Assigning moderation duties"
}
```

Suspend or restore access:

```json
{
  "action": "suspend",
  "reason": "Temporary access review"
}
```

Supported roles are `student`, `moderator`, and `admin`; supported actions are
`suspend` and `restore`. Self-suspension and self-demotion are rejected. A
suspension revokes the target's active sessions; restoration does not revive
them, so the user must sign in again. The database rechecks that the acting
administrator remains usable when applying the operation.

---

### POST /api/auth/reset-password

Request a password reset email. Rate limited: 3 per hour per IP.

**Request:** `{ "email": "student@example.com" }`

**Response 200:** Returns the same generic response for existing and
nonexistent accounts. A reset email is attempted only for an existing account;
delivery failures are logged internally without changing the public response.

---

### POST /api/auth/resend-confirmation

Request a new confirmation email. Rate limited: 5 per 15 minutes per IP.

**Request:** `{ "email": "student@example.com" }`

**Response 200:** Returns the same generic response for confirmed, pending, and
nonexistent accounts. A message is sent only for a pending account; delivery
failures are logged internally without changing the public response.

---

### POST /api/auth/reset-password/confirm

Confirm password reset with token.

**Request:** `{ "token": "64-char-hex", "password": "NewSecurePass123!" }`

**Response 200:** `{ "success": true }` — also revokes all existing sessions.

---

### POST /api/auth/change-password

Change the authenticated user's password. Requires a valid session and CSRF
token; limited to 5 attempts per user per minute.

**Request:**

```json
{
  "current_password": "CurrentSecurePass123!",
  "new_password": "NewSecurePass456!"
}
```

The new password must meet the same policy as signup and recovery. A successful
change clears any pending recovery token, revokes all sessions (including the
current device), and clears the current session cookie. The user must sign in
again.

---

## Resources Endpoints

All write operations require auth + CSRF token.

Browsing resources is provided by the authenticated server-rendered
`GET /resources` page, not an API endpoint. It supports exact `category` and
`branch` filters, `semester` values 1–8, and a case-insensitive literal
substring `search` across title, description, and subject. Results are ordered
by `created_at DESC, id ASC`; there is no resource-sort parameter. `page`
defaults to 1, `pageSize` defaults to 12 and is capped at 50, and out-of-range
pages clamp to the final page. `uploaded=true` only displays the post-upload
success banner; it does not filter results.

---

### POST /api/resources

Create a resource record after uploading the file.
Use the reference returned by `POST /api/upload`; remote storage URLs are not
accepted.

**Request:**

```json
{
  "title": "Data Structures Notes",
  "description": "Comprehensive notes for DS",
  "category": "notes",
  "subject": "Data Structures",
  "semester": 3,
  "branch": "CSE",
  "file_url": "/api/files/00000000-0000-4000-8000-000000000001"
}
```

---

### GET /api/resources/[id]

Get a single resource by ID.

---

### POST /api/resources/[id]/view

Record a successfully loaded, authenticated resource-detail visit. A given
resource increments at most once per signed-in session, including across
refreshes, retries, and concurrent tabs; a different session may increment it
again. This includes visits by the uploader. Metadata/prefetch requests, failed
detail reads, and document previews do not increment the count.

---

### PATCH /api/resources/[id]

Update an owner's resource metadata or perform a staff-authorized update.
Administrators and moderators can change verification; the owner cannot change
the verification flag. Staff-authorized mutations require the separate action
password.

---

### DELETE /api/resources/[id]

Delete a resource and its storage file as its owner or as an administrator or
moderator. Staff deletion of another user's resource requires the separate
action password.

---

### POST /api/resources/[id]/ratings

Submit or update a star rating.

**Request:** `{ "rating": 4, "comment": "Very helpful!" }`

**Notes:** Ratings are peer reviews: the resource uploader receives `403` when creating or editing a rating on their own resource. A `NULL` `uploaded_by` (for a resource whose uploader was deleted) does not block ratings from current users. The unique constraint prevents duplicate ratings; `PATCH` updates only the caller's existing rating.

---

### POST /api/resources/[id]/download

Increment download count and return the file URL.

---

### GET /api/resources/[id]/preview

Get a presigned URL for PDF preview.

---

## Admin Maintenance Timeline

### GET /api/admin/maintenance-timeline?from=YYYY-MM-DD&to=YYYY-MM-DD

Admin-only, private/no-store date-range data for the Maintenance History chart.
Both dates are required valid calendar dates, and `from` must not be after
`to`. Live requests paginate workflow runs for that range with a 10-page cap;
the response reports availability/completeness so uncovered or partially
loaded buckets remain unknown. Preview accounts receive fictional, date-relative
data locally without a GitHub request. The Admin page's summary cards and
run-history tables continue to use the latest 10 runs per workflow.

---

## Assignments Endpoints

All operations scoped to the authenticated user.

### GET /api/assignments

List assignments. Query params: `status`, `priority`, `sort`.

### POST /api/assignments

Create assignment.

**Request:**

```json
{
  "title": "Lab Report 3",
  "description": "Write up experiment results",
  "due_date": "2026-08-01T23:59:00Z",
  "priority": "high",
  "subject": "Physics Lab"
}
```

### GET/PATCH/DELETE /api/assignments/[id]

Read, update, or delete an assignment (owner only).

---

## Lost Items Endpoints

### GET /api/lost-items

List active items. Query params: `status` (`lost`|`found`), `category`, `search`, `page`.

### POST /api/lost-items

Post a new lost or found item.

**Request:**

```json
{
  "title": "Blue Backpack",
  "description": "Left in library room 204",
  "category": "accessories",
  "status": "lost",
  "location": "Library",
  "reward": 100
}
```

### GET/PATCH/DELETE /api/lost-items/[id]

Read, update (owner only), or delete (owner/admin only).

### GET /api/lost-items/messages

Get messages for an item. Requires auth + item participation.

### POST /api/lost-items/messages

Send a message. Max 2 per participant (DB trigger enforced).

**Request:** `{ "item_id": "uuid", "receiver_id": "uuid", "message": "I found it!" }`

---

## Claims Endpoints

### GET /api/claims

List claims. Item owners see all claims on their items; claimers see their own.

### POST /api/claims

Submit a claim on an item.

**Request:** `{ "item_id": "uuid", "message": "This is my wallet, it has initials JD." }`

### PATCH /api/claims/[id]

Update claim status (item owner only).

**Request:** `{ "status": "approved" }`

---

## Feedback Endpoints

### POST /api/feedback

Submit feedback.

**Request:**

```json
{
  "type": "bug",
  "subject": "Search not working on mobile",
  "description": "Search results do not update on mobile.",
  "priority": "medium"
}
```

Students can view their own submissions at `/feedback`; admins and moderators
can review all submissions there and in the admin panel.

### PUT /api/admin/feedback/[id]

Resolve feedback. Requires an authenticated admin or moderator session and
CSRF protection.

**Request:** `{ "status": "resolved" }`

Only `open` and `in-progress` feedback can transition to `resolved`. Repeating
the request for an already resolved item is an idempotent success; `closed`
feedback cannot be reopened. The update preserves the author's submission and
emits a best-effort staff action in the security audit log. Students continue
to see the current status of their own submissions on `/feedback`.

---

## Upload Endpoint

### POST /api/upload

Upload a file to private filesystem storage. The returned reference is served
through the authenticated `/api/files/{id}` endpoint.

**Form data:** `file` (multipart), `type` (`resource` or `image`)

**Limits:** 50 MB for documents and 10 MB for images. The server validates
file signatures, MIME types, extensions, and size.

**Response:**

```json
{
  "success": true,
  "data": {
    "assetId": "uuid",
    "reference": "/api/files/uuid",
    "fileName": "notes.pdf",
    "fileSize": 12345,
    "fileType": "application/pdf"
  }
}
```

---

## Admin Endpoints

Feedback resolution accepts an authenticated admin or moderator. User-role
and account-access actions are admin-only.

### PUT /api/admin/users/[id]

Admin-only, CSRF-protected role and account-access actions. Role changes require
`{ "role": "student" | "moderator" | "admin", "reason": "..." }`;
suspension/restoration require
`{ "action": "suspend" | "restore", "reason": "..." }`. Reasons are trimmed and
must contain 1–500 characters. A successful response returns the target ID,
role, and suspension state. Reapplying the current role or suspension state is
an idempotent no-op, still recorded in the audit log. An existing profile with
no assigned role may be set to one of the supported values.

Student and moderator requests are forbidden. Self-suspension and
self-demotion return `409`; removing the last usable administrator also
returns `409`. Suspension revokes all current sessions in the same transaction
and blocks sign-in and session creation until restoration. Restoration does
not revive old sessions; the user must sign in again. Successful actions are
recorded in `public.security_audit_log` transactionally, including actor,
target, reason, and before/after state. The shared app database role cannot
execute the privileged function or directly change role/suspension state.

The `20261203_admin_account_actions.sql` migration is required before deploying
the updated route. Configure the dedicated
`DB_ADMIN_ACTIONS_USER=campusconnect_admin_actions_login` and
`DB_ADMIN_ACTIONS_PASSWORD` for every web instance. During a mixed-version
deployment, older instances cannot update roles after the database revokes
their direct write privilege; deploy the migration and credential before the
new app version. Older instances fail closed for role writes during overlap.
A rollback to a version that does not check suspension state is unsafe while
suspended accounts exist; use a compatible rollback release or restore the
affected accounts through the authorized path first. Do not expose the new
controls until every serving instance enforces suspension state.

### PUT /api/admin/feedback/[id]

`PUT` resolves an open or in-progress feedback item as described above.

---

---

## Health Endpoint

### GET /api/health

Unauthenticated liveness check. Does not access the database.

**Response 200:** `{ "status": "ok" }`

### GET /api/health/ready

Unauthenticated readiness check for deployment health checks. Returns ready
only when the database migration state is marked complete and accessible to the
application runtime role. The check uses a single-row query with a 1.5-second
PostgreSQL statement timeout.

**Response 200:** `{ "status": "ready" }`

**Response 503:** `{ "status": "not_ready" }`

---

## Error Responses

| Status | Meaning                                                           |
| ------ | ----------------------------------------------------------------- |
| 400    | Invalid request body (Zod validation failed)                      |
| 401    | Not authenticated                                                 |
| 403    | CSRF validation failed, or forbidden                              |
| 404    | Resource not found (also used for IDOR — "not yours" returns 404) |
| 429    | Rate limit exceeded                                               |
| 500    | Internal server error (details logged, not exposed)               |

Error body: `{ "error": "human-readable message" }`
