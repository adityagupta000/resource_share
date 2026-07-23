# Security Implementation

CampusConnect implements defence-in-depth across authentication, data access, transport, and audit layers.

---

## Password Hashing — Argon2id

Passwords are hashed with **Argon2id** (winner of the Password Hashing Competition), the current OWASP recommendation.

Parameters used (well above OWASP minimums):

| Parameter     | Value          | Purpose                                                       |
| ------------- | -------------- | ------------------------------------------------------------- |
| `type`        | `argon2id`     | Hybrid mode — resists both side-channel and GPU attacks       |
| `memoryCost`  | 65536 (64 MiB) | Forces high RAM usage per attempt — defeats GPU/ASIC cracking |
| `timeCost`    | 3              | Three passes over memory                                      |
| `parallelism` | 4              | Four independent lanes                                        |

Implementation: [lib/auth/self-hosted.ts](lib/auth/self-hosted.ts)

```ts
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
} as const;
```

The hash is stored in `auth.users.encrypted_password`. The encoded string includes the algorithm, parameters, and salt — so no separate salt column is needed.

---

## Session Management — JWT + Server-Side Sessions

Sessions use a two-layer approach:

1. **JWT** signed with `HS256` — contains `sub` (user ID) and `email`
2. **`auth.sessions` row** in PostgreSQL — the JWT is stored server-side so it can be revoked

This means logout is real: deleting the session row immediately invalidates the token even before JWT expiry.

Session properties:

- Stored in an **httpOnly, Secure, SameSite=Lax** cookie — never accessible to JavaScript
- **30-day sliding expiry** — activity extends the window automatically
- **All sessions revoked** on password change or reset
- Sessions table is indexed on `(token)` and `(user_id, expires_at)` for fast lookup

---

## CSRF Protection

Double-submit cookie pattern implemented in [lib/security/csrf-middleware.ts](lib/security/csrf-middleware.ts):

- A random CSRF token is set as a readable cookie (`csrf_token`)
- All POST/PUT/PATCH/DELETE requests must include it as a header (`x-csrf-token`)
- Server validates the header matches the cookie value
- CSRF violations are logged to `security_audit_log`

---

## Rate Limiting

Implemented in [lib/security/rate-limit.ts](lib/security/rate-limit.ts) using an in-memory sliding window:

| Endpoint                        | Limit                            |
| ------------------------------- | -------------------------------- |
| `POST /api/auth/signin`         | 5 attempts per 15 minutes per IP |
| `POST /api/auth/signup`         | 3 attempts per hour per IP       |
| `POST /api/auth/reset-password` | 3 attempts per hour per IP       |

---

## Input Validation and Sanitization

- All API routes validate input with **Zod schemas** before processing
- Email addresses are normalised to lowercase and trimmed at entry
- HTML characters are escaped in user-supplied text to prevent XSS
- File uploads validate MIME type and size before storage

---

## PostgreSQL Row-Level Security

All user-data tables have RLS enabled with policies enforcing:

- Users can only read/write their own rows
- Admins and moderators have elevated access where appropriate
- The `auth.uid()` function (a stub returning the user ID from the application layer) is used in policy expressions

Tables with RLS: `profiles`, `resources`, `assignments`, `feedback`, `ratings`, `lost_items`, `claims`, `item_messages`

---

## Security Audit Log

All significant auth events are written to `public.security_audit_log`:

- Login success and failure (with IP and user-agent)
- Signup
- Email confirmation
- CSRF violations

The table has a 90-day retention function (`cleanup_old_audit_logs()`). Currently write-only from the application — no admin UI reads it yet.

---

## Email Confirmation

New accounts require email confirmation before the first login (`EMAIL_CONFIRMATION_REQUIRED=true`). The confirmation token is a 64-character hex string generated with `crypto.randomBytes(32)`.

---

## Password Reset

Reset tokens are single-use, 64-character hex strings with a **1-hour expiry**. On successful reset, all existing sessions for the user are revoked.

---

## What Was Removed (Security Improvements This Session)

| Removed                     | Replaced With                         | Reason                                                                |
| --------------------------- | ------------------------------------- | --------------------------------------------------------------------- |
| bcrypt (14 rounds)          | Argon2id (m=64MiB, t=3, p=4)          | Argon2id is memory-hard — defeats GPU/ASIC attacks; OWASP-recommended |
| Supabase Auth               | Self-hosted JWT + PostgreSQL sessions | Full control; no third-party auth dependency                          |
| `auth.refresh_tokens` table | —                                     | Was never used by the application                                     |
| `/api/auth/storage` route   | —                                     | Supabase cookie bridge with no callers                                |
