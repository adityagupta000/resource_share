# API Documentation

[Complete route/method inventory](#complete-implemented-route-inventory) · [Validation and failures](#input-schemas-and-failure-interpretation)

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

**Response format:** Route-specific JSON, streamed bytes or redirects; there
is no universal success envelope. Examples use synthetic accounts and IDs.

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
  "reason": "Assigning moderation duties",
  "actionPassword": "<separate-staff-action-password>"
}
```

Suspend or restore access:

```json
{
  "action": "suspend",
  "reason": "Temporary access review",
  "actionPassword": "<separate-staff-action-password>"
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

Create a star rating; use PATCH on this same path to update an existing rating.

**Request:** `{ "rating": 4, "comment": "Very helpful!" }`

**Notes:** Ratings are peer reviews: the resource uploader receives `403` when creating or editing a rating on their own resource. A `NULL` `uploaded_by` (for a resource whose uploader was deleted) does not block ratings from current users. The unique constraint prevents duplicate ratings; `PATCH` updates only the caller's existing rating.

---

### POST /api/resources/[id]/download

Stream authorized private file bytes and increment the download count.

---

### GET /api/resources/[id]/preview

Stream authorized PDF bytes with private cache headers and range support.
Non-PDF files return 415. No browser-facing presigned URL is issued.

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

### GET /assignments (page)

The server-rendered page lists the current user's assignments. There is no
collection GET API at `/api/assignments`; page filters and ordering are in
`app/(dashboard)/assignments/page.tsx`.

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

### GET /lost-and-found (page)

The server-rendered page lists non-expired items with status, category,
literal search and offset pagination. `/api/lost-items` has POST only.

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
  "reward_offered": "Optional reward"
}
```

### GET/PATCH/DELETE /api/lost-items/[id]

Read, update (owner only), or delete (owner/admin only).

### GET /api/lost-items/messages

Get messages for an item. Requires auth + item participation.

### POST /api/lost-items/messages

Send a message. Max two per requester after poster opening (database enforced); poster replies are exempt from this count cap.

**Request:** `{ "itemId": "00000000-0000-4000-8000-000000000001", "receiverId": "00000000-0000-4000-8000-000000000002", "messageText": "I have identifying information." }`

---

## Claims Endpoints

### Claim reads (server-rendered item page)

The item detail page selects owner/claimant-scoped claims. `/api/claims`
exports POST only, with no collection GET handler.

### POST /api/claims

Submit a claim on an item.

**Request:** `{ "item_id": "00000000-0000-4000-8000-000000000001", "claim_description": "This is my wallet, with identifying marks." }`

### PATCH /api/claims/[id]

Update claim status (item owner only).

**Request:** `{ "action": "approve" }` (or `reject`).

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

**Request:** `{ "status": "resolved", "actionPassword": "<separate-staff-action-password>" }`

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

**Form data:** `file` (multipart), `type` (`resource`, `image`, or `profile`)

**Limits:** 50 MiB for documents and 10 MiB for images. The server validates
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

Additional route-specific statuses: 202 accepts a completed metadata deletion
with deferred physical cleanup; 409 reports uniqueness/state/account-action
conflicts; 413 rejects oversized bodies/files; 415 rejects unsupported file or
preview types; 416 rejects invalid byte ranges; 428 requires staff credential
enrollment; 503 reports unavailable identity capacity, auth/dependencies or
readiness. These codes are not emitted by every handler. A 404 can conceal an
authorization boundary; a database/storage failure does not universally imply
there were no earlier side effects.

Error body: `{ "error": "human-readable message" }`

## Complete implemented route inventory

Checked against all tracked `app/**/route.ts` exports at source base `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`, including export aliases. Dynamic `[id]` values are UUIDs where handler validation requires them. Each subsection names the actual source and a representative test; [all test files](../tests/README.md) explain the wider coverage. Unsupported collection GETs are not APIs merely because a page lists those entities.

For protected requests, proxy JWT checks precede route-specific live auth/CSRF/role/ownership checks. A valid JWT does not prove a current session. Proxy and shared guard errors can return 401, 403, 429 or configuration/service errors before handler bodies below; preview mutation guards apply separately. See [Security](SECURITY.md#api-security) for actual order and [quotas](SECURITY.md#limiter-implementation-and-evidence-boundaries) for key scopes, capacity, headers and restart behavior. HTTP success envelopes differ; streamed bytes and redirects are not JSON.

### PUT /api/admin/feedback/[id]

Source: [app/api/admin/feedback/[id]/route.ts](../app/api/admin/feedback/[id]/route.ts). Test: [tests/api/feedback-authorization.test.ts](../tests/api/feedback-authorization.test.ts).

Input: Staff resolveFeedbackSchema: status=resolved, actionPassword.

Admin/moderator; CSRF; feedback-resolution 30/min plus action-password quota. UPDATE only open/in-progress; already resolved is idempotent, closed returns 409. Best-effort audit; success keys success/feedback.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `error, fieldErrors`; `success, unchanged, data`. Byte/redirect responses follow the contract above.

### GET /api/admin/maintenance-timeline

Source: [app/api/admin/maintenance-timeline/route.ts](../app/api/admin/maintenance-timeline/route.ts). Test: [tests/api/admin-maintenance-timeline.test.ts](../tests/api/admin-maintenance-timeline.test.ts).

Input: from/to valid YYYY-MM-DD calendar dates, ordered range.

Exact admin role; private/no-store timeline object; invalid dates 400, missing identity 401, forbidden role 403. Reads paginated GitHub history or fictional preview data; no database writes.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`. Byte/redirect responses follow the contract above.

### PUT /api/admin/users/[id]

Source: [app/api/admin/users/[id]/route.ts](../app/api/admin/users/[id]/route.ts). Test: [tests/integration/admin-account-actions.integration.test.ts](../tests/integration/admin-account-actions.integration.test.ts).

Input: UUID; strict role+reason or action=suspend|restore+reason; actionPassword.

Exact admin, CSRF, admin-user-action 20/min and action-password gate. Dedicated pool calls auth.admin_manage_user; account state, revoked sessions and audit commit together. Self/last-usable-admin conflicts 409, missing target 404.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `error, fieldErrors`; `success, unchanged, data`. Byte/redirect responses follow the contract above.

### POST /api/analytics/vitals

Source: [app/api/analytics/vitals/route.ts](../app/api/analytics/vitals/route.ts). Test: [tests/lib/web-vitals.test.ts](../tests/lib/web-vitals.test.ts).

Input: Allowlisted metric JSON, capped 1 KiB; configured name/type/value/rating/timestamp ranges.

Live account, no CSRF wrapper; analytics-vitals 60/min. Optional outbound forwarding with one-second timeout; no persistence, invalid input 400, provider unavailable/delivery 503/502.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`. Byte/redirect responses follow the contract above.

### GET / PATCH / DELETE /api/assignments/[id]

Source: [app/api/assignments/[id]/route.ts](../app/api/assignments/[id]/route.ts). Test: [tests/api/assignments-profile-validation.test.ts](../tests/api/assignments-profile-validation.test.ts).

Input: UUID; PATCH optional title/subject/description/due_date/priority/status.

GET returns assignment scoped by user_id; PATCH/DELETE require CSRF and distinct 30/min operation keys. Owner-only SQL; hidden/missing row 404; no-update body 400. DELETE success uses success.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `success, data`; `success`; `data`. Byte/redirect responses follow the contract above.

### POST /api/assignments

Source: [app/api/assignments/route.ts](../app/api/assignments/route.ts). Test: [tests/api/assignments-profile-validation.test.ts](../tests/api/assignments-profile-validation.test.ts).

Input: createAssignmentSchema: title, due_date; optional subject/description/priority/status.

Live account, CSRF, assignment-create 10/min; INSERT derives user_id from session; success 201 with assignment. Collection GET is not implemented.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `assignment`; `error`. Byte/redirect responses follow the contract above.

### POST /api/auth/change-password

Source: [app/api/auth/change-password/route.ts](../app/api/auth/change-password/route.ts). Test: [tests/api/auth-change-password.test.ts](../tests/api/auth-change-password.test.ts).

Input: current_password,new_password; server password policy.

Live account, CSRF, password-change 5/min. Verifies old password; transactional new hash, recovery clearing and all-session revocation; clears cookie. Wrong current password 400, success/message on success.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `success, message`; `error`. Byte/redirect responses follow the contract above.

### GET / POST /api/auth/confirm

Source: [app/api/auth/confirm/route.ts](../app/api/auth/confirm/route.ts). Test: [tests/api/auth-confirmation.test.ts](../tests/api/auth-confirmation.test.ts).

Input: GET token query redirects; POST token query plus password in JSON/form.

Public link path, anonymous verification 5/15min, no CSRF. GET never consumes token. POST binds digest/24-hour link to password, confirms account and creates session; HTML accepts produce redirects, JSON errors use confirmationFailure. Welcome mail is a subsequent effect.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`. Byte/redirect responses follow the contract above.

### POST /api/auth/resend-confirmation

Source: [app/api/auth/resend-confirmation/route.ts](../app/api/auth/resend-confirmation/route.ts). Test: [tests/api/auth-resend-confirmation.test.ts](../tests/api/auth-resend-confirmation.test.ts).

Input: Normalized email JSON.

Public, 5/15min/IP, no CSRF; pending account gets a new link and attempted mail, generic success prevents account-state disclosure. Invalid address 400, send-service failure 503.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `success, message`; `error, fieldErrors`; `error`. Byte/redirect responses follow the contract above.

### GET / POST /api/auth/reset-password/confirm

Source: [app/api/auth/reset-password/confirm/route.ts](../app/api/auth/reset-password/confirm/route.ts). Test: [tests/integration/auth-token-lifecycle.integration.test.ts](../tests/integration/auth-token-lifecycle.integration.test.ts).

Input: GET token query redirects; POST token,password JSON.

Public link-token, 5/15min/IP, no CSRF. Strict token minimum length 32 plus valid password; digest/one-hour/row-lock check. Invalid or expired returns 400; success revokes sessions and returns success/message.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `error`; `success, message`. Byte/redirect responses follow the contract above.

### POST /api/auth/reset-password

Source: [app/api/auth/reset-password/route.ts](../app/api/auth/reset-password/route.ts). Test: [tests/api/auth-password-reset-request.test.ts](../tests/api/auth-password-reset-request.test.ts).

Input: Normalized email JSON.

Public, 3/hour/IP, no CSRF; issues recovery digest for an existing user and attempts mail. Generic success for missing accounts and mail failure; malformed/invalid body 400, unexpected service error 500.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `success, message`; `error, fieldErrors`; `error`. Byte/redirect responses follow the contract above.

### GET /api/auth/session

Source: [app/api/auth/session/route.ts](../app/api/auth/session/route.ts). Test: [tests/integration/auth-session-revocation.integration.test.ts](../tests/integration/auth-session-revocation.integration.test.ts).

Input: Cookie only.

Live JWT/database session and profile check; no separate route quota or refresh. Safe user projection; 401 missing/invalid session, 404 missing profile, 500 service failure.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `user`. Byte/redirect responses follow the contract above.

### POST /api/auth/signin

Source: [app/api/auth/signin/route.ts](../app/api/auth/signin/route.ts). Test: [tests/api/auth-signin-route.test.ts](../tests/api/auth-signin-route.test.ts).

Input: Normalized email and nonempty password JSON.

Public; dedicated 5/15min/IP, no CSRF. Argon2 verifies, confirmation/suspension checked, session inserted before cookie. Audit is best-effort, last_login update asynchronous. 200 success/user/message; 401 credentials, 403 confirmation, 503 service/identity capacity.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `success, user, message`; `error`; `error, resend_available`. Byte/redirect responses follow the contract above.

### POST /api/auth/signout

Source: [app/api/auth/signout/route.ts](../app/api/auth/signout/route.ts). Test: [tests/api/signout-phase03.test.ts](../tests/api/signout-phase03.test.ts).

Input: Session cookie and CSRF token.

CSRF, no operation quota. Revoke presented session digest and clear cookie; success is state-idempotent, no cookie handler result 400, revocation failure 503. Proxy can reject earlier.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `success, message`. Byte/redirect responses follow the contract above.

### POST /api/auth/signup

Source: [app/api/auth/signup/route.ts](../app/api/auth/signup/route.ts). Test: [tests/integration/auth-signup-preservation.integration.test.ts](../tests/integration/auth-signup-preservation.integration.test.ts).

Input: email,password,name; optional roll_number,branch,semester JSON.

Public 3/hour/IP, no CSRF; server schema/policy validates and auth/profile creation persists. Audit/mail are later effects, not one atomic HTTP transaction. 201 success/user/requires_confirmation/message; conflict 409; mail/config failure 503 can follow account creation.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, retry_available`; `error, fieldErrors`; `success, message, user, requires_confirmation`; `error`. Byte/redirect responses follow the contract above.

### PATCH /api/claims/[id]

Source: [app/api/claims/[id]/route.ts](../app/api/claims/[id]/route.ts). Test: [tests/integration/phase07-conversations-postgres.integration.test.ts](../tests/integration/phase07-conversations-postgres.integration.test.ts).

Input: UUID; strict action=approve|reject.

Owner-only; CSRF, claim-decision 20/min. Item-then-claim locks and database triggers make decision and competing rejection atomic. 200 claim, conflicts 409, forbidden 403, missing 404.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `error, fieldErrors`. Byte/redirect responses follow the contract above.

### POST /api/claims

Source: [app/api/claims/route.ts](../app/api/claims/route.ts). Test: [tests/api/claims.test.ts](../tests/api/claims.test.ts).

Input: Strict item_id UUID, claim_description 10–1000 trimmed characters.

CSRF then validation then live auth/quota claims 20/min. Item lock and pending INSERT in transaction; no synthetic message; self claim 403, missing 404, expired/claimed/duplicate conflict 409.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `error`. Byte/redirect responses follow the contract above.

### POST /api/feedback

Source: [app/api/feedback/route.ts](../app/api/feedback/route.ts). Test: [tests/api/feedback-authorization.test.ts](../tests/api/feedback-authorization.test.ts).

Input: createFeedbackSchema: type,subject,description; optional priority/resource_id/screenshot_url.

Live account, CSRF, feedback-create 5/min; validated author-owned INSERT. Referenced resource checked; unauthorized relation 403. Success 201 with feedback. Lists are server-rendered, not GET API.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `error`; `success, data`. Byte/redirect responses follow the contract above.

### GET /api/files/[id]

Source: [app/api/files/[id]/route.ts](../app/api/files/[id]/route.ts). Test: [tests/api/private-file-route.test.ts](../tests/api/private-file-route.test.ts).

Input: UUID plus optional Range header.

Live account; private-file-read 60/min. Metadata/state/reference access check then byte stream; 200/206, inaccessible/missing 404, invalid range 416. No mutation, private/no-store.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`. Byte/redirect responses follow the contract above.

### GET /api/health/ready

Source: [app/api/health/ready/route.ts](../app/api/health/ready/route.ts). Test: [tests/api/health-route.test.ts](../tests/api/health-route.test.ts).

Input: None.

Public DB readiness probe; migration ready row under app role and 1500ms statement timeout. 200 status=ready or 503 status=not_ready.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `status`. Byte/redirect responses follow the contract above.

### GET /api/health

Source: [app/api/health/route.ts](../app/api/health/route.ts). Test: [tests/api/health-route.test.ts](../tests/api/health-route.test.ts).

Input: None.

Public liveness JSON status=ok with implicit 200; no DB, auth or CSRF.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `status`. Byte/redirect responses follow the contract above.

### GET / PATCH / DELETE /api/lost-items/[id]

Source: [app/api/lost-items/[id]/route.ts](../app/api/lost-items/[id]/route.ts). Test: [tests/api/assignments-profile-validation.test.ts](../tests/api/assignments-profile-validation.test.ts).

Input: UUID; PATCH allowed lost-item fields and optional actionPassword; DELETE optional staff credential.

GET authenticated item/profile, expiry/owner visibility and caller-scoped context. PATCH owner or allowed staff path; DELETE owner/staff; CSRF and shared lost-item-mutation 30/min. Image locks/retirement, deferred physical cleanup can return 202 cleanupPending.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `error, fieldErrors`; `success, cleanupPending, data`; `success, data`; `success, cleanupPending`; `success`. Byte/redirect responses follow the contract above.

### GET / POST /api/lost-items/messages

Source: [app/api/lost-items/messages/route.ts](../app/api/lost-items/messages/route.ts). Test: [tests/api/lost-item-messages-access.test.ts](../tests/api/lost-item-messages-access.test.ts).

Input: GET itemId query; POST strict itemId,receiverId,messageText.

Live participants; GET read 60/min, POST CSRF/send 30/min. Poster opening and two-per-requester admission enforced in transaction/triggers. 200 messages, POST 201; missing/hidden conversation 404, closed/limit conflict 409, invalid input 400.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `messages`; `error, fieldErrors`; `message`. Byte/redirect responses follow the contract above.

### POST /api/lost-items

Source: [app/api/lost-items/route.ts](../app/api/lost-items/route.ts). Test: [tests/integration/private-uploads-postgres.integration.test.ts](../tests/integration/private-uploads-postgres.integration.test.ts).

Input: createLostItemSchema: title,description,category,location; optional status,date_lost,reward_offered,item_image_url.

CSRF, live account, lost-items-create 10/min; item plus optional locked owned image activation transaction; 201 item, unavailable asset 404, invalid shape 400.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `error`. Byte/redirect responses follow the contract above.

### POST /api/preview/exit

Source: [app/api/preview/exit/route.ts](../app/api/preview/exit/route.ts). Test: [tests/e2e/role-previews.spec.ts](../tests/e2e/role-previews.spec.ts).

Input: CSRF; existing preview/session cookies if any.

CSRF; clears preview cookie, returns destination based on cookie validity/JWT precheck. This destination hint is not a live-session authorization grant.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `destination`. Byte/redirect responses follow the contract above.

### POST /api/preview/start

Source: [app/api/preview/start/route.ts](../app/api/preview/start/route.ts). Test: [tests/e2e/role-previews.spec.ts](../tests/e2e/role-previews.spec.ts).

Input: role=student|moderator|admin JSON.

Public preview entry plus CSRF; validates preview role and sets separate signed two-hour preview cookie. No database account/session creation. Invalid role 400, success true.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `success`. Byte/redirect responses follow the contract above.

### POST /api/profile/revalidate

Source: [app/api/profile/revalidate/route.ts](../app/api/profile/revalidate/route.ts). Test: [tests/api/assignments-profile-validation.test.ts](../tests/api/assignments-profile-validation.test.ts).

Input: No business body.

Live account, CSRF, profile-cache-revalidate 10/min; revalidates profile/dashboard paths/tags and returns success; not a persisted profile update.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `success`; `error`. Byte/redirect responses follow the contract above.

### PATCH /api/profile

Source: [app/api/profile/route.ts](../app/api/profile/route.ts). Test: [tests/api/profile-picture.test.ts](../tests/api/profile-picture.test.ts).

Input: Strict nonempty name/roll_number/semester/branch/profile_picture_asset_id PATCH.

Live account, CSRF, profile-update 30/min. Owner-derived UPDATE with optional image lock/activation/retirement transaction; success profile; unavailable asset 404, roll conflict 409. No bio update field is supported here.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `error`; `success, data`. Byte/redirect responses follow the contract above.

### POST /api/resources/[id]/download

Source: [app/api/resources/[id]/download/route.ts](../app/api/resources/[id]/download/route.ts). Test: [tests/api/private-resource-delete.test.ts](../tests/api/private-resource-delete.test.ts).

Input: UUID; POST plus CSRF.

Live account, download 30/min; resolve active matching asset and stream attachment bytes, update downloads. File response is not a JSON URL. Physical stream and DB counter are not an exactly-once transfer transaction.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`. Byte/redirect responses follow the contract above.

### GET /api/resources/[id]/preview

Source: [app/api/resources/[id]/preview/route.ts](../app/api/resources/[id]/preview/route.ts). Test: [tests/api/private-file-route.test.ts](../tests/api/private-file-route.test.ts).

Input: UUID plus optional Range header.

Live account, resource-preview 60/min. PDF-only active asset; streams inline, 415 non-PDF, 404 unavailable, 206/416 ranges. No object-store signed URL exposed.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`. Byte/redirect responses follow the contract above.

### POST / PATCH /api/resources/[id]/ratings

Source: [app/api/resources/[id]/ratings/route.ts](../app/api/resources/[id]/ratings/route.ts). Test: [tests/api/resource-ratings.test.ts](../tests/api/resource-ratings.test.ts).

Input: POST integer rating 1–5/comment; PATCH also ratingId.

Live account, CSRF; resource-rating shared 10/min. Uploader cannot rate own resource (403); resource-null uploader permitted. Unique pair prevents duplicate POST (409); PATCH user-scopes rating. Trigger updates average, response success/rating/average_rating.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `success, rating, average_rating`. Byte/redirect responses follow the contract above.

### GET / PATCH / DELETE /api/resources/[id]

Source: [app/api/resources/[id]/route.ts](../app/api/resources/[id]/route.ts). Test: [tests/api/private-resource-delete.test.ts](../tests/api/private-resource-delete.test.ts).

Input: UUID; PATCH metadata/verified/actionPassword; DELETE optional actionPassword.

GET resource for authenticated catalog; PATCH/DELETE owner or authorized staff with shared resource-mutation 30/min and CSRF. Verification/cross-owner staff actions require action password. Deletion queues file transactionally, physical cleanup later; 202 cleanupPending or 200 success.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `error, fieldErrors`; `success, data`; `success, cleanupPending`; `success`. Byte/redirect responses follow the contract above.

### POST /api/resources/[id]/view

Source: [app/api/resources/[id]/view/route.ts](../app/api/resources/[id]/view/route.ts). Test: [tests/api/resource-views.test.ts](../tests/api/resource-views.test.ts).

Input: UUID and session cookie; no body.

Live account plus CSRF, no separate operation quota. One SQL CTE locks resource and session, inserts unique resource/session pair and conditionally increments views. Returns views; missing resource 404, invalidated session 401.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`; `views`. Byte/redirect responses follow the contract above.

### POST /api/resources

Source: [app/api/resources/route.ts](../app/api/resources/route.ts). Test: [tests/integration/private-uploads-postgres.integration.test.ts](../tests/integration/private-uploads-postgres.integration.test.ts).

Input: createResourceSchema including private file_url.

Live account, CSRF, resource-create 10/min; owner/purpose/expiry asset lock, resource INSERT and activation transaction. 201 resource; inaccessible uploaded asset 404.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `error`; `success, data`. Byte/redirect responses follow the contract above.

### POST / DELETE /api/upload

Source: [app/api/upload/route.ts](../app/api/upload/route.ts). Test: [tests/api/private-upload-failure.test.ts](../tests/api/private-upload-failure.test.ts).

Input: POST multipart file/type; DELETE fileId or legacy path query.

Live account, CSRF; upload 10/min, upload-delete 20/min. POST validates sizes/extensions/MIME/signature, writes bytes then metadata; 200 success/data. 413 size, 415 format, 400 malformed; DELETE checks owner/state then removes/queues file. See storage residual risk.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error, fieldErrors`; `error`; `success, data`; `error, code, requestId`. Byte/redirect responses follow the contract above.

### GET /api/uploads/[...path]

Source: [app/api/uploads/[...path]/route.ts](../app/api/uploads/[...path]/route.ts). Test: [tests/api/private-file-route.test.ts](../tests/api/private-file-route.test.ts).

Input: Legacy path.

GET always unavailable 404; proxy can short-circuit too. Not an authenticated compatibility serving route.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): `error`. Byte/redirect responses follow the contract above.

### GET /auth/callback

Source: [app/auth/callback/route.ts](../app/auth/callback/route.ts). Test: [tests/api/auth-confirmation.test.ts](../tests/api/auth-confirmation.test.ts).

Input: token query.

Legacy GET redirects into confirmation flow; no implicit confirmation/session bypass.

Declared JSON shapes in this path's handlers/helpers (alternatives, not a combined schema): . Byte/redirect responses follow the contract above.

## Input schemas and failure interpretation

`lib/validation.ts` supplies create/update resource, assignment, feedback, profile, claim, message and rating schemas. Resource title 3–200 characters, description up to 1,000, subject 2–100, tags at most 10 with 50 characters each; resource category is notes/pyq/assignment/books. Semester is integer 1–8 and branch is the enumerated set in that file. PATCH resource cannot replace file_url and only staff may set verified. Profile accepts name 2–100, roll_number at most 50, optional nullable semester/branch and profile_picture_asset_id; unknown keys and empty updates are rejected. Lost-item title 3–255, description 10–2,000, location 3–255, category 1–100, optional date_lost, reward_offered and image reference. Claim notes are trimmed 10–1,000; message text trimmed 1–2,000. Ratings are integer 1–5 with optional 500-character comment. Feedback subject is 5–200, description 10–2,000, and type/priority are enums. These configured bounds are not runtime benchmark results. Null/omission behavior is schema-specific; resource/lost-item/profile PATCH schemas are strict, while assignment update behavior has its own field selection and no-fields check. The unused generic resourceFilterSchema does not set the actual catalog page defaults.

Shared auth readers limit body bytes to 64 KiB; multipart uses MAX_MULTIPART_BYTES = 50 MiB + 2 MiB overhead, while actual image file bytes remain capped at 10 MiB. Staff password failures can return 428 missing enrollment, 400 missing/oversized password, 403 invalid password/role and 429 its independent quota. These are in addition to the outer route quota. Parameter values stay bound in SQL. File operations and SMTP cannot roll back with PostgreSQL, so a failed HTTP response does not universally imply no side effect; signup mail/audit failure and upload compensation are important examples.

Safe synthetic examples throughout are illustrative request/response shapes, not recorded real accounts, JWTs or credentials. Error bodies can include `fieldErrors`, `code`, `requestId` or `message` depending on the handler. 202 cleanupPending means the row operation succeeded while physical cleanup remains queued; it is not a failed deletion response. 409 describes the route's conflict (unique pair/state/last-admin), not a universal retry guarantee.
