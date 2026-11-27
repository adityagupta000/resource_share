# Security Features

> Defence-in-depth security implementation for CampusConnect

## OWASP Top 10 Coverage

| Risk                      | Mitigation                                                               |
| ------------------------- | ------------------------------------------------------------------------ |
| SQL Injection             | Parameterized queries (`pg` library) throughout; no string concatenation |
| XSS                       | Input sanitization; HTML escaping on output                              |
| CSRF                      | Double-submit cookie pattern on all mutating endpoints                   |
| IDOR                      | `verifyOwnership()` helper; same 404 for "not found" and "not yours"     |
| Security Misconfiguration | Security headers (CSP, HSTS, X-Frame-Options, etc.) on every response    |
| Broken Authentication     | Argon2id + JWT + httpOnly cookies; server-side session revocation        |
| Sensitive Data Exposure   | TLS required; cookies marked Secure; RLS isolates user data              |
| Broken Access Control     | RBAC (student / moderator / admin) + PostgreSQL RLS                      |
| Injection                 | Zod schema validation at all API boundaries                              |
| Insufficient Logging      | `security_audit_log` records all auth and security events                |

---

## Authentication

**Argon2id password hashing** (m=64 MiB, t=3, p=4) — memory-hard, defeats GPU/ASIC cracking.

**JWT sessions (HS256)** stored server-side in `auth.sessions`:

- Logout is real — deleting the session row invalidates the token immediately
- All sessions revoked on password reset
- `httpOnly, Secure, SameSite=Lax` cookie — not accessible to JavaScript
- Fixed expiry from `JWT_EXPIRY` (30 days by default); activity does not extend it

**No Supabase Auth** — fully self-hosted in [lib/auth/self-hosted.ts](../lib/auth/self-hosted.ts).

---

## CSRF Protection

Double-submit cookie pattern — all POST/PUT/PATCH/DELETE endpoints:

1. Server sets readable `csrf_token` cookie on every response
2. Client reads it and sends it in `x-csrf-token` header
3. Server validates using `timingSafeEqual()` (prevents timing attacks)
4. Violations → 403 + audit log entry

---

## Rate Limiting

In-memory sliding windows. Anonymous auth quotas use the normalized client IP;
the trusted deployment proxy must overwrite `x-campusconnect-client-ip`.
User-Agent is not part of quota identity. Authenticated operation quotas are
keyed by operation and verified user ID.

| Endpoint                   | Limit        |
| -------------------------- | ------------ |
| `/api/auth/signin`         | 5 per 15 min |
| `/api/auth/signup`         | 3 per hour   |
| `/api/auth/reset-password` | 3 per hour   |

---

## Input Validation

Every API route:

1. Validates with a **Zod schema** before processing
2. Sanitizes HTML characters before storage
3. Uses parameterized queries — SQL injection impossible at the query layer

File uploads additionally:

- MIME type checked via magic bytes (not just extension)
- Max file size enforced client- and server-side
- Filename sanitized (alphanumeric, dots, underscores, hyphens only)

---

## PostgreSQL Row-Level Security

PostgreSQL row-level policies enforce data isolation at the database level:

- Users can only access their own rows (assignments, feedback, ratings)
- Lost items and resources: public read, owner-only write
- Claims and messages: scoped to participants only
- Admin role bypasses restrictions where appropriate

---

## Security Audit Log

`public.security_audit_log` records:

- Login success / failure (with IP and user-agent)
- Signup, email confirmation
- Password change / reset
- Rate limit violations
- CSRF violations
- Unauthorized access attempts
- Admin actions

90-day automatic retention. Indexed on event_type, severity, user_id, created_at, ip_address.

---

## Security Headers

Applied by [lib/security/headers.ts](../lib/security/headers.ts) on every response:

- `Content-Security-Policy` — restricts script/style/connect sources
- `Strict-Transport-Security` — 1-year HSTS with preload
- `X-Frame-Options: DENY` — prevents clickjacking
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` — disables camera, microphone, geolocation, payment

---

## Email Confirmation

New accounts cannot log in until the email address is confirmed. Confirmation tokens are 64-character hex strings (`crypto.randomBytes(32)`) with no expiry (single-use).

`EMAIL_CONFIRMATION_REQUIRED=true` in `.env` controls this.

---

## Password Reset

Reset tokens are:

- 64-character hex strings (`crypto.randomBytes(32)`)
- 1-hour expiry
- Single-use (deleted on successful reset)
- Trigger revocation of all existing sessions for the user

---

## Related Documentation

- [Security](SECURITY.md) — implementation details
- [Security](SECURITY.md) — security implementation notes
- [Architecture](ARCHITECTURE.md) — security layer diagram
