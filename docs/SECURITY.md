# Security

> Security implementation details for CampusConnect

---

## Password Hashing — Argon2id

Passwords are hashed with **Argon2id**, the OWASP-recommended algorithm (winner of the Password Hashing Competition).

Parameters:

| Parameter     | Value          | Purpose                                                 |
| ------------- | -------------- | ------------------------------------------------------- |
| `type`        | `argon2id`     | Hybrid — resists side-channel and GPU attacks           |
| `memoryCost`  | 65536 (64 MiB) | Forces high RAM per attempt — defeats GPU/ASIC cracking |
| `timeCost`    | 3              | Three passes over memory                                |
| `parallelism` | 4              | Four independent lanes                                  |

Implementation in [lib/auth/self-hosted.ts](../lib/auth/self-hosted.ts):

```ts
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
} as const;
```

The encoded hash string includes the algorithm, parameters, and salt — no separate salt column needed.

---

## Session Management

Sessions use two layers:

1. **JWT (HS256)** — signed with `JWT_SECRET`, contains `sub` (user ID) and `email`
2. **`auth.sessions` row** — JWT stored server-side so it can be revoked

This means logout is real: deleting the row invalidates the token immediately, before JWT expiry.

Cookie properties:

- `httpOnly: true` — never accessible to JavaScript
- `secure: true` — HTTPS only in production
- `sameSite: 'lax'`
- Fixed expiry from `JWT_EXPIRY` (default 30 days); activity does not extend it
- Password reset revokes all sessions for the user

---

## Email confirmation and password reset links

New confirmation and reset links contain a random token; the database stores
only its SHA-256 digest. The server hashes the submitted link token before
matching it. Confirmation links expire after 24 hours, reset links after one
hour, and each link can be consumed only once. Opening a confirmation link
does not consume it; the user must explicitly confirm on the page.

If a confirmation link is expired or was issued by an older release, request a
fresh one from the resend form at
`/auth/sign-up-success?retry=<URL-encoded-email>`. The form submits the email
to `POST /api/auth/resend-confirmation`. For a reset link, use
`/auth/forgot-password`; the page submits the email to
`POST /api/auth/reset-password` and displays a generic response.

Older releases accepted raw tokens stored by legacy rows. After this fix is
deployed, those raw-token links are rejected; users must request a fresh link.
Existing digest-backed links remain valid until expiry or use. No database
migration or bulk token update is required: legacy values may remain stored,
but the new verifier never compares a submitted token directly with a stored
value. Resending or requesting a reset replaces the stored value with a new
digest.

For the Render rollout:

1. Deploy the reviewed commit to the web service and wait for Render to report
   the deployment as live.
2. Record and verify the deployed commit SHA using the procedure in
   [NEON_DATABASE.md](./NEON_DATABASE.md).
3. If the service runs multiple instances, wait for the old deployment's
   instances to drain; do not treat the change as fully enforced while an old
   instance can still receive requests. Only after the old revision has
   stopped serving should operators tell users that legacy raw-token links
   must be resent.

During a rolling deployment, an older instance may continue accepting raw
tokens. Rolling back to a release with the raw-token fallback restores that
behavior; after rollback, the fix is not effective again until the hardened
revision is redeployed and older instances have drained.

---

## Administrator account actions

Role changes, suspension, and restoration are exposed only through
`PUT /api/admin/users/{id}`. The route requires an authenticated administrator,
CSRF validation, rate limiting, and a required reason. The database function
revalidates the actor inside its transaction; it serializes account actions,
blocks self-demotion/self-suspension, and preserves at least one other usable
administrator.

The function runs as the database owner. The web application invokes it through
a separate two-connection pool using the fixed login
`campusconnect_admin_actions_login`, configured with
`DB_ADMIN_ACTIONS_PASSWORD`. That login inherits only `EXECUTE` on the guarded
function; it cannot directly write `profiles.role`, `auth.account_access`,
`auth.sessions`, or `security_audit_log`. The shared application login can read
suspension state for authorization checks but cannot directly update that state
or execute the function.

Suspension state and its audit record commit atomically with deletion of all
active target sessions. New session creation locks the auth-user row and checks
suspension in the same transaction, and token validation rejects suspended
accounts. Restoration clears suspension metadata but leaves revoked sessions
revoked.

The permission changes and required Render environment setting are described
in [NEON_DATABASE.md](./NEON_DATABASE.md). Do not roll the application back to
a release without suspension enforcement while any suspended accounts remain.

---

## CSRF Protection

Double-submit cookie pattern (all POST/PUT/PATCH/DELETE):

1. Server sets a readable `csrf_token` cookie on every response
2. Client reads it and sends it as an `x-csrf-token` header on mutating requests
3. Server compares header value to cookie value using `timingSafeEqual()`
4. Mismatch → 403, event logged to `security_audit_log`

Implementation: [lib/security/csrf-tokens.ts](../lib/security/csrf-tokens.ts), [lib/csrf.server.ts](../lib/csrf.server.ts)

---

## Rate Limiting

In-memory sliding windows. Anonymous auth quotas use the normalized client IP;
the trusted deployment proxy must overwrite `x-campusconnect-client-ip`.
User-Agent is not part of quota identity. Authenticated operation quotas are
keyed by operation and verified user ID.

| Endpoint                        | Limit            |
| ------------------------------- | ---------------- |
| `POST /api/auth/signin`         | 5 per 15 minutes |
| `POST /api/auth/signup`         | 3 per hour       |
| `POST /api/auth/reset-password` | 3 per hour       |

Implementation: [lib/security/rate-limit.ts](../lib/security/rate-limit.ts)

---

## Security Headers

Applied by the Next.js proxy on every response:

| Header                      | Value                                                                      |
| --------------------------- | -------------------------------------------------------------------------- |
| `Content-Security-Policy`   | `default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; ...` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains; preload`                             |
| `X-Frame-Options`           | `DENY`                                                                     |
| `X-Content-Type-Options`    | `nosniff`                                                                  |
| `Referrer-Policy`           | `strict-origin-when-cross-origin`                                          |
| `Permissions-Policy`        | `camera=(), microphone=(), geolocation=(), payment=()`                     |

---

## Input Validation and Sanitization

- All API routes validate input with **Zod schemas** before any processing
- HTML characters escaped on output (XSS prevention)
- SQL injection prevented by parameterized queries throughout — sanitization is defence-in-depth only
- Filename sanitization: alphanumeric, dots, underscores, hyphens only; directory traversal blocked
- Prototype pollution prevention: `__proto__`, `constructor`, `prototype` keys rejected

---

## PostgreSQL Row-Level Security

All user-data tables have RLS enabled. The `auth.uid()` function (a stub in self-hosted setup) returns the current user's UUID, used in all policy expressions.

| Table           | Policy summary                                                 |
| --------------- | -------------------------------------------------------------- |
| `profiles`      | User reads/writes own row; admins see all                      |
| `resources`     | Public read; owner or admin can UPDATE/DELETE                  |
| `assignments`   | User sees only own rows                                        |
| `lost_items`    | Public read; owner can UPDATE/DELETE                           |
| `claims`        | Owner or claimer can SELECT; owner updates claim status        |
| `item_messages` | Sender or receiver can SELECT; receiver can UPDATE (mark read) |
| `feedback`      | User sees own; admin sees all                                  |
| `ratings`       | User sees own; UNIQUE constraint prevents duplicates           |

---

## Security Audit Log

All significant auth and security events written to `public.security_audit_log`:

- `login_success`, `login_failed`, `logout`
- `signup`, `email_confirmed`
- `password_changed`, `password_reset`
- `rate_limit_exceeded`, `csrf_token_invalid`
- `unauthorized_access`, `admin_action`

90-day retention via `cleanup_old_audit_logs()` (scheduled by cron service). Currently write-only — no admin UI yet.

---

## API Security

All endpoints (except `/api/auth/signin`, `/api/auth/signup`, `/api/health`) require a valid JWT cookie.

Request validation order on mutating endpoints:

1. JWT validation (signature + expiry + sessions table lookup)
2. CSRF token validation
3. Rate limit check
4. Zod schema validation
5. Ownership / role check
6. Database operation (RLS enforced)

Error responses never expose stack traces or internal schema details.

---

## File Upload Security

- Client validates MIME type and file size before upload
- Server checks magic bytes (not just extension) before accepting
- New files are stored in a private filesystem volume and served through
  authenticated API routes with `private, no-store` cache headers
- Filename sanitized before storage

---

## Security Checklist

### Pre-deployment

- [ ] `JWT_SECRET` is a 256-bit (64-char) random key (`openssl rand -base64 64`)
- [ ] `DB_PASSWORD` changed from default
- [ ] `SESSION_COOKIE_SECURE=true`
- [ ] `NODE_ENV=production`
- [ ] `APP_URL` set to actual domain
- [ ] HTTPS / reverse proxy configured
- [ ] Port 5432 blocked by firewall (Postgres must not be public)
- [ ] Port 3000 blocked by firewall (use reverse proxy only)

### Monthly maintenance

- [ ] Review `security_audit_log` for anomalies
- [ ] `npm audit` for dependency vulnerabilities
- [ ] Verify a recent paired database-and-upload backup and complete a test restore
- [ ] Review rate limit violations in logs

---

## Related Documentation

- [Security Features](SECURITY_FEATURES.md) — feature-level security summary
- [Security Features](SECURITY_FEATURES.md) — feature-level security summary
- [Architecture](ARCHITECTURE.md) — security layers diagram
