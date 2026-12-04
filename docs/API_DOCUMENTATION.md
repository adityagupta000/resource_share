# API Documentation

> RESTful API reference for CampusConnect

**Base URL:** `http://localhost:3000/api` (development) / `https://your-domain.edu/api` (production)

**Authentication:** JWT stored in `httpOnly` cookie (`campusconnect_session`)

**CSRF:** All POST/PUT/PATCH/DELETE endpoints require an `x-csrf-token` header matching the `csrf_token` cookie value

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
  "message": "Account created. Check your email to confirm your address."
}
```

**Notes:** Email confirmation required before login (`EMAIL_CONFIRMATION_REQUIRED=true`).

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
    "email": "student@example.com",
    "role": "student"
  }
}
```

---

### POST /api/auth/signout

Destroy session. Deletes the `auth.sessions` row and clears the cookie.

**Response 200:** `{ "success": true }`

---

### GET /api/auth/session

Returns current session user. Does not refresh the session.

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

**Response 200:** Always returns success (prevents email enumeration).

---

### POST /api/auth/reset-password/confirm

Confirm password reset with token.

**Request:** `{ "token": "64-char-hex", "password": "NewSecurePass123!" }`

**Response 200:** `{ "success": true }` — also revokes all existing sessions.

---

## Resources Endpoints

All write operations require auth + CSRF token.

### GET /api/resources

List resources with optional filters.

**Query params:** `category`, `semester`, `branch`, `search`, `sort` (`date`|`downloads`|`rating`), `page`, `limit`

**Response 200:**

```json
{
  "resources": [...],
  "total": 42,
  "page": 1,
  "limit": 20
}
```

---

### POST /api/resources

Create a resource record after uploading the file.

**Request:**

```json
{
  "title": "Data Structures Notes",
  "description": "Comprehensive notes for DS",
  "category": "notes",
  "subject": "Data Structures",
  "semester": 3,
  "branch": "CSE",
  "file_url": "https://storage.supabase.co/..."
}
```

---

### GET /api/resources/[id]

Get a single resource by ID.

---

### PUT /api/resources/[id]

Update resource (owner or admin only).

---

### DELETE /api/resources/[id]

Delete resource and its storage file (owner or admin only).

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

### GET/PUT/DELETE /api/assignments/[id]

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

### GET/PUT/DELETE /api/lost-items/[id]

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

### PUT /api/claims/[id]

Update claim status (item owner only).

**Request:** `{ "status": "approved" }`

---

## Feedback Endpoints

### GET /api/feedback

List feedback. Students see own; admins see all.

### POST /api/feedback

Submit feedback.

**Request:**

```json
{
  "title": "Search not working on mobile",
  "description": "...",
  "category": "bug"
}
```

### GET/PUT/DELETE /api/feedback/[id]

Read, update, or delete feedback (owner or admin).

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

All require `role = 'admin'`.

### GET/PUT /api/admin/resources/[id]

Review and verify/reject resource uploads.

### GET/PUT /api/admin/users/[id]

List users and update roles.

### GET/PUT /api/admin/feedback/[id]

Review feedback and add admin notes.

---

---

## Health Endpoint

### GET /api/health

No auth required.

**Response 200:** `{ "status": "ok" }`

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
