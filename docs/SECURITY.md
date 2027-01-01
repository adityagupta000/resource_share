# Security

[Limiter implementation](#limiter-implementation-and-evidence-boundaries) · [Independent-process probe](#independent-process-reproduction) · [Control limits](#control-coverage-and-limitations)

- [Controls by risk](#controls-by-risk) · [Password Hashing — Argon2id](#password-hashing--argon2id) · [Session Management](#session-management)
- [Password Reset and Email Confirmation Tokens](#password-reset-and-email-confirmation-tokens) · [CSRF Protection](#csrf-protection) · [Rate Limiting](#rate-limiting)
- [Security Headers](#security-headers) · [Input Validation and Sanitization](#input-validation-and-sanitization) · [User Directory and Role Management](#user-directory-and-role-management)
- [PostgreSQL Roles, RLS, and Student Data Boundaries](#postgresql-roles-rls-and-student-data-boundaries) · [Security Audit Log](#security-audit-log) · [Operational Logging](#operational-logging)
- [API Security](#api-security) · [Lost-item Claim and Message State](#lost-item-claim-and-message-state) · [File Upload Security](#file-upload-security)
- [Security Checklist](#security-checklist) · [Related Documentation](#related-documentation)

> Security implementation details for CampusConnect

---

## Controls by risk

| Risk                      | Mitigation                                                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| SQL Injection             | Parameterized queries (`pg` library) throughout; no string concatenation                                                     |
| XSS                       | Input sanitization; HTML escaping on output                                                                                  |
| CSRF                      | Route-applied double-submit checks on selected mutations; public auth and Web Vitals routes are exceptions                   |
| IDOR                      | Route-specific SQL owner predicates and participant checks; reusable helpers are used only where called                      |
| Security Misconfiguration | Proxy security headers on continuation branches; not every response                                                          |
| Broken Authentication     | Argon2id + JWT + httpOnly cookies; server-side session revocation                                                            |
| Sensitive Data Exposure   | HTTPS deployments should use Secure cookies; application queries enforce ownership                                           |
| Broken Access Control     | RBAC and ownership checks in application routes; database roles limit service privileges                                     |
| Injection                 | Zod validation on route inputs where applicable                                                                              |
| Insufficient Logging      | Selected sign-in, signup, and staff-action events are written to `security_audit_log`; see the scope and access limits below |

## Password Hashing — Argon2id

Passwords are hashed with **Argon2id**, the OWASP-recommended algorithm (winner of the Password Hashing Competition).

Parameters:

| Parameter     | Value          | Purpose                                                      |
| ------------- | -------------- | ------------------------------------------------------------ |
| `type`        | `argon2id`     | Hybrid — resists side-channel and GPU attacks                |
| `memoryCost`  | 65536 (64 MiB) | Requires memory per attempt and raises offline guessing cost |
| `timeCost`    | 3              | Three passes over memory                                     |
| `parallelism` | 4              | Four independent lanes                                       |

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

## Session Management

Sessions use two layers:

1. **JWT (HS256)** — signed with `JWT_SECRET`, contains `sub` (user ID) and `email`
2. **`auth.sessions` row** — SHA-256 digest of the JWT stored server-side so
   the session can be looked up and revoked without storing the bearer token

This means logout is real: deleting the row invalidates the token immediately, before JWT expiry.

Cookie properties:

- `httpOnly: true` — never accessible to JavaScript
- `secure` — forced by `SESSION_COOKIE_SECURE=true`; explicitly disabled by
  `SESSION_COOKIE_SECURE=false`; otherwise enabled when `NODE_ENV=production`.
  The checked-in Compose default is `true`, while the generated local
  `.env.template` opts out for HTTP development.
- `sameSite` — `SESSION_COOKIE_SAMESITE`, defaulting to `lax`; the checked-in
  Compose and example environment files use `lax`. These repository defaults
  do not prove the effective values in a hosted deployment.
- `path: '/'`, host-only (no `Domain` attribute)
- Expiry is derived from the JWT's `exp` claim; activity does not extend it
- Password reset revokes all sessions for the user

Signout clears the same host-only cookie at `/`, with `Max-Age=0` and an
expired `Expires` value. It preserves the configured `Secure`, `HttpOnly`, and
`SameSite` attributes. Operators can verify the sign-in/confirmation response
cookie attributes in browser DevTools without copying or exporting the cookie
value; treat that value as a session credential.

Authentication queries return explicit projections. The password hash is
selected only by the password-verification path; the identity returned from
sign-in, signup, confirmation, and recovery contains only the account ID and
email. Confirmation and recovery digests remain in the database and are not
included in those results. Session lookup returns the safe auth-user fields,
while `GET /api/auth/session` serializes an explicit profile allowlist.

<details>
<summary>Authentication reference</summary>

**Argon2id password hashing** (m=64 MiB, t=3, p=4) — memory-hard, raises the cost of offline guessing.

**JWT sessions (HS256)** are sent in the browser cookie; only their lowercase
SHA-256 digests are stored in `auth.sessions`:

- Logout is real — deleting the session row invalidates the token immediately
- Database lookups hash the presented JWT before comparing it with the stored digest
- All sessions revoked on password reset
- Administrator suspension revokes all sessions and blocks sign-in until restoration
- `httpOnly` session cookie; `SameSite` defaults to Lax and is configurable.
  `Secure` defaults on when `NODE_ENV=production`, but
  `SESSION_COOKIE_SECURE=false` can override it; local settings may opt out.
- Fixed expiry from `JWT_EXPIRY` (30 days by default); activity does not extend it

**No Supabase Auth** — fully self-hosted in [lib/auth/self-hosted.ts](../lib/auth/self-hosted.ts).

</details>

## Password Reset and Email Confirmation Tokens

Password-reset and email-confirmation links contain a random bearer token. The
application stores only its SHA-256 digest and derives the digest from the
submitted link token during verification. The stored database value is never
accepted as a submitted token.

Existing raw-token rows cannot be reliably distinguished from digest rows:
both representations are 64-character hexadecimal strings, and the schema
has no format marker. Legacy raw-token links therefore stop working when the
digest-only verification is deployed. Users can request a password-reset link
again or use the confirmation-resend flow; newly issued digest-backed links
continue to work.

All application instances serving these endpoints must run the digest-only
verification before traffic is routed to them. Older versions accept a stored
database value directly, so leaving an older instance active (or rolling back
to one) would restore the vulnerability, including for newly issued tokens.
Drain old instances before enabling these endpoints on the new version; if a
rollback is necessary, keep the fixed token verification or disable these
endpoints until the fixed version is restored. No schema migration is required.

<details>
<summary>Email Confirmation reference</summary>

New accounts cannot log in until the email address is confirmed. Confirmation
tokens are 64-character hex strings (`crypto.randomBytes(32)`), expire 24 hours
after `confirmation_sent_at` is set, and are single-use.

`EMAIL_CONFIRMATION_REQUIRED=true` in `.env` controls this.

</details>

<details>
<summary>Password Reset reference</summary>

Reset tokens are:

- 64-character hex strings (`crypto.randomBytes(32)`)
- 1-hour expiry
- Single-use (deleted on successful reset)
- Trigger revocation of all existing sessions for the user

</details>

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

The proxy provisions a matching `csrf_token` (HttpOnly) and
`csrf_token_value` (readable) cookie pair only on requests that continue
through its security-header branch. Both use `SameSite=Lax`; their `Secure`
attribute follows `NODE_ENV === "production"` and is independent of
`SESSION_COOKIE_SECURE`. Thus the local Compose profile, which uses
`NODE_ENV=production` but may set `SESSION_COOKIE_SECURE=false`, still marks
the CSRF cookies `Secure`.

`withCSRFProtection()` checks POST, PUT, PATCH, and DELETE only on handlers
that use that wrapper. The client reads `csrf_token_value` and sends it as
`x-csrf-token`; the handler compares that header to the HttpOnly
`csrf_token` cookie using a timing-safe comparison. The proxy provisions
cookies but does not validate mutation headers. Public sign-in/signup and
link-token recovery routes, plus authenticated `/api/analytics/vitals`, do
not use the route CSRF wrapper; see the route matrix below. Static bypasses,
proxy redirects, legacy-upload 404s, and unauthenticated 401s do not receive
the proxy-issued cookie pair. CSRF failures are not written to the database
audit log.

Implementation: [lib/security/csrf-tokens.ts](../lib/security/csrf-tokens.ts), [lib/csrf.server.ts](../lib/csrf.server.ts)

<details>
<summary>CSRF Protection reference</summary>

The proxy provisions matching HttpOnly and readable CSRF cookies on eligible
continuation responses. Their SameSite setting is Lax; their Secure flag
depends on `NODE_ENV`, not `SESSION_COOKIE_SECURE`.

Only routes that apply `withCSRFProtection()` enforce the token on
POST/PUT/PATCH/DELETE. The client sends the readable `csrf_token_value` as
`x-csrf-token`; the route wrapper compares it with the HttpOnly `csrf_token`
cookie. The proxy provisions tokens but does not validate mutation headers.
Public auth/link-token operations and authenticated Web Vitals are examples
without this wrapper. See [SECURITY.md](SECURITY.md#csrf-protection) for
allowlist, route order, and cookie settings.

</details>

## Rate Limiting

By default, the only trusted network identity header is
`X-CampusConnect-Client-IP`. The application accepts it only when it contains
one valid IPv4 or IPv6 address. It does not use `X-Forwarded-For`, `X-Real-IP`,
or `User-Agent` for quota keys or authentication audit IPs. A custom
deployment ingress must remove any client-supplied
`X-CampusConnect-Client-IP` and set it to the verified source address.

For a Render public web service, set
`TRUSTED_CLIENT_IP_SOURCE=render` to use only `CF-Connecting-IP`. The
application validates that this header contains one IPv4 or IPv6 address and
ignores `X-CampusConnect-Client-IP` and `X-Forwarded-For` in this mode. This
assumes requests reach the app through Render's public Cloudflare-protected
ingress. Render documents automatic Cloudflare DDoS protection and that a web
service's listening port is not directly reachable from the public internet.
However, services in the same Render workspace and region can also reach a
web service over Render's private network. Before setting this variable,
verify in the Render workspace that all such private-network callers are
trusted or that the alternate path is blocked. Do not infer this trust from
`CF-Ray`, `Host`, or header presence alone. If this condition cannot be
verified, leave the variable unset and keep the production limiter fail-closed.

When the selected trusted identity header is missing or malformed, production
routes using IP-based quotas fail closed with `503` before their handler runs;
local development and tests use one fixed local bucket and do not trust
caller-supplied forwarding headers.
Authenticated operation quotas use the verified account ID, so students behind
the same campus NAT do not consume one another's quota.

### Method-by-method mutation matrix

Public authentication quotas use the trusted client IP and a route-specific
fixed window. All other quotas below use the verified account ID and a
60-second fixed window. A 429 includes `Retry-After` with the remaining window
in seconds; the route's business database, mail, or storage action is not run
after the quota is exceeded.

| Method                                  | Authentication / CSRF    |                                  Limit | Work and user impact                                                           |
| --------------------------------------- | ------------------------ | -------------------------------------: | ------------------------------------------------------------------------------ |
| `POST /api/auth/signin`                 | Public; no CSRF          |                        5 / 15 min / IP | Password verification and session creation                                     |
| `POST /api/auth/signup`                 | Public; no CSRF          |                          3 / hour / IP | Account/profile creation and confirmation mail                                 |
| `POST /api/auth/reset-password`         | Public; no CSRF          |                          3 / hour / IP | Account lookup and recovery mail when applicable                               |
| `POST /api/auth/resend-confirmation`    | Public; no CSRF          |                        5 / 15 min / IP | Account lookup and confirmation mail when applicable                           |
| `POST /api/auth/confirm`                | Link token; no CSRF      |                        5 / 15 min / IP | Token consumption and session creation                                         |
| `POST /api/auth/reset-password/confirm` | Link token; no CSRF      |                        5 / 15 min / IP | Password update and session revocation transaction                             |
| `POST /api/auth/change-password`        | Account + CSRF           |                      5 / min / account | Password update and session revocation transaction                             |
| `POST /api/auth/signout`                | Session cookie + CSRF    |                           Unrestricted | Revokes only the caller's session; repeat after revocation is state-idempotent |
| `POST /api/analytics/vitals`            | Account session; no CSRF |                     60 / min / account | Validated allowlisted metric; optional bounded outbound request                |
| `POST /api/assignments`                 | Account + CSRF           |                     10 / min / account | Inserts one user-owned assignment                                              |
| `PATCH /api/assignments/[id]`           | Account + CSRF           |                     30 / min / account | Updates one user-owned assignment                                              |
| `DELETE /api/assignments/[id]`          | Account + CSRF           |                     30 / min / account | Deletes one user-owned assignment                                              |
| `PATCH /api/profile`                    | Account + CSRF           |                     30 / min / account | Profile update; may attach a temporary image and retire the old reference      |
| `POST /api/profile/revalidate`          | Account + CSRF           |                     10 / min / account | Revalidates profile/dashboard cache paths                                      |
| `POST /api/resources`                   | Account + CSRF           |                     10 / min / account | Resource insert and private-file attachment transaction                        |
| `PATCH /api/resources/[id]`             | Account + CSRF           |                     30 / min / account | Updates one resource row                                                       |
| `DELETE /api/resources/[id]`            | Account + CSRF           |                     30 / min / account | Deletes resource and retires/deletes its private file                          |
| `POST /api/resources/[id]/ratings`      | Account + CSRF           |  10 / min / account, shared with PATCH | Checks and inserts a rating; reads updated aggregate                           |
| `PATCH /api/resources/[id]/ratings`     | Account + CSRF           |   10 / min / account, shared with POST | Updates a rating and reads updated aggregate                                   |
| `POST /api/resources/[id]/download`     | Account + CSRF           |                     30 / min / account | Streams private file and increments download counter                           |
| `POST /api/lost-items`                  | Account + CSRF           |                     10 / min / account | Lost-item insert and image attachment transaction                              |
| `PATCH /api/lost-items/[id]`            | Account + CSRF           | 30 / min / account, shared with DELETE | Locks/updates item; may replace or clean up stored image                       |
| `DELETE /api/lost-items/[id]`           | Account + CSRF           |  30 / min / account, shared with PATCH | Deletes item and cleans up its private image                                   |
| `POST /api/claims`                      | Account + CSRF           |                     20 / min / account | Pending claim only; the poster opens conversation by replying                  |
| `PATCH /api/claims/[id]`                | Account + CSRF           |                     20 / min / account | Claim decision, item state, and conversation updates in one transaction        |

The Web Vitals producer is loaded by the root theme provider, but the analytics
route is not public: the root Proxy requires a valid session, and the handler
rechecks authentication. Consequently, metrics emitted on public pages without
a session are rejected. The request body is capped at 1 KiB. Accepted metrics
are LCP, INP, CLS, or TTFB; duration values are finite and between 0 and
600,000 ms, while CLS is between 0 and 100. Timestamps must be integer epoch
milliseconds from the previous 24 hours through five minutes in the future.
LCP, INP, and CLS require matching `name`/`type` values and a `rating` of
`good`, `needs-improvement`, or `poor` consistent with the metric thresholds;
TTFB has only `type`, `value`, and `timestamp`. Only those validated fields are
forwarded. Request URLs, user agents, and arbitrary client fields are not
forwarded. Provider forwarding is disabled when `NEXT_PUBLIC_ANALYTICS_URL` is
unset; configured requests have a one-second timeout.
| Method | Authentication / CSRF | Limit | Work and user impact |
|---|---|---|---|
| `POST /api/feedback` | Account + CSRF | 5 / min / account | Inserts one feedback record |
| `PUT /api/admin/users/[id]` | Admin + CSRF | 20 / min / account | Changes role or suspension in a guarded transaction with audit/session effects; protects the last usable admin |
| `PUT /api/admin/feedback/[id]` | Admin/moderator + CSRF | 30 / min / account | Resolves open or in-progress feedback; repeat resolution is idempotent |
| `POST /api/upload` | Account + CSRF | 10 / min / account | Parses, validates, and stores an object plus asset record |
| `DELETE /api/upload` | Account + CSRF | 20 / min / account | Retires asset, deletes temporary object, then removes metadata |
| `POST /api/lost-items/messages` | Account + CSRF | 30 / min / account | Inserts a message in a transaction; rejected claimants remain denied |

The shared quotas for resource ratings and lost-item edits/deletes prevent
switching HTTP methods to obtain a separate allowance. Claim creation retains
its existing 20/minute account quota and safe retry behavior.

The upload, resource, lost-item, and messaging limits protect repeatable storage
or database work. Assignment limits bound repeated row creation and edits
without coupling one student's quota to another's. Signout is deliberately
unrestricted because it can only revoke the supplied session and repeated
revocation does not change application state.

`GET /api/resources/[id]/preview` remains 60/minute/account; `GET
/api/files/[id]` 60/minute/account; and `GET /api/lost-items/messages`
60/minute/account. `GET /api/auth/confirm` only forwards to the confirmation UI
and does not verify or consume a token. `GET /api/auth/session` has no separate
route quota.

Both active stores are process-local and fixed-window. Anonymous auth entries
expire at their window boundary, are swept every five minutes, and use separate capacities: 10,000 shared route/IP keys and 5,000 dedicated sign-in identities; a full store rejects new identities with `503` until capacity
is available. Account-operation entries expire after 60 seconds, are swept
every minute, and are capped at 10,000 unique account/operation keys; a new key at
capacity is denied rather than growing memory. A Node process restart clears
both stores and therefore resets active quotas.

The repository's documented deployment is a single app service/container, so
per-process state matches that topology. It does not provide a shared store and
would not enforce aggregate quotas across app replicas. Add shared storage only
if deployment changes to multiple concurrent app processes/replicas.

`compose.yaml` binds the app to loopback and defines no ingress/reverse-proxy
service. The hosted proxy's header-stripping/overwrite behavior is therefore an
external assumption that cannot be proven from this repository; verify it in
the actual ingress configuration before production traffic. The legacy
`RATE_LIMITS.FILE_UPLOAD`, generic API limits, and `authLimiter` are not wired
to the routes listed above.

Implementation: [lib/security/rate-limit.ts](../lib/security/rate-limit.ts),
[lib/rate-limit.ts](../lib/rate-limit.ts), and
[lib/api-utils.ts](../lib/api-utils.ts).

<details>
<summary>Rate Limiting reference</summary>

In-memory fixed windows. IP-based public quotas use only the validated
`X-CampusConnect-Client-IP` header; the ingress must strip any client-provided
copy and overwrite it with the verified source IP. `X-Forwarded-For` and
`X-Real-IP` are not trusted. In production, a missing or malformed trusted
identity fails closed with `503`; local development uses a fixed local bucket.
Authenticated operation quotas are keyed by operation and verified user ID.
Both stores are bounded and expire entries; restart clears them. See
[SECURITY.md](SECURITY.md#rate-limiting) for the complete route matrix, storage
caps, and deployment assumptions.

| Endpoint                          | Limit                |
| --------------------------------- | -------------------- |
| `/api/auth/signin`                | 5 per 15 min / IP    |
| `/api/auth/signup`                | 3 per hour / IP      |
| `/api/auth/reset-password`        | 3 per hour / IP      |
| `/api/analytics/vitals`           | 60 per min / account |
| `/api/upload`                     | 10 per min / user    |
| `/api/upload` (DELETE)            | 20 per min / user    |
| `/api/lost-items/messages` (POST) | 30 per min / user    |

</details>

## Security Headers

The Next.js proxy applies this policy to requests that continue through its
security-header branch: public allowlisted paths and paths whose JWT passes
the proxy's signature/claim precheck. That precheck does not query
`auth.sessions` or verify a current role. This table describes the production
policy generated when `NODE_ENV=production`, not observed headers from a live
hosted ingress:

| Header                      | Production value                                                                                                                                                                                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Content-Security-Policy`   | `default-src 'self'; script-src 'self' 'nonce-{per-response}'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests` |
| `Strict-Transport-Security` | `max-age=31536000; includeSubDomains; preload`                                                                                                                                                                                                                                                              |
| `X-Frame-Options`           | `DENY`                                                                                                                                                                                                                                                                                                      |
| `X-Content-Type-Options`    | `nosniff`                                                                                                                                                                                                                                                                                                   |
| `Referrer-Policy`           | `strict-origin-when-cross-origin`                                                                                                                                                                                                                                                                           |
| `Permissions-Policy`        | `camera=(), microphone=(), geolocation=(), payment=()`                                                                                                                                                                                                                                                      |

`{per-response}` is replaced with a fresh nonce and forwarded to Next.js for
hydration scripts; the theme bootstrap receives it explicitly. This makes the
root layout dynamically rendered. Production `script-src` excludes
`'unsafe-inline'` and `'unsafe-eval'`, and does not allow external image hosts
or blob scripts. `style-src 'unsafe-inline'` is retained because the installed
Sonner 2.0.8 toast package creates an inline `<style>` element without a nonce.
An isolated production Chromium check confirmed that a nonce/hash-only style
policy blocks this runtime injection. The UI also uses React style attributes
and component-generated style blocks. Removing the style exception requires
replacing or patching the toast integration and validating affected pages.
`worker-src blob:` is retained for PDF.js worker compatibility. Development
adds `'unsafe-eval'` for React debugging and localhost/WebSocket connections
for Next.js HMR; neither is in the production `script-src`.

These headers are not emitted on every response: static-asset bypasses,
redirects, legacy-upload 404s, and unauthenticated API 401s return before the
security-header branch. A JWT-configuration-error 503 is a separate branch
that applies the security headers but does not issue CSRF cookies. Check the
actual response at the deployed ingress if it adds, replaces, or strips
headers; that behavior is outside this repository.

<details>
<summary>Security Headers reference</summary>

Applied by [lib/security/headers.ts](../lib/security/headers.ts) to responses
that reach a security-header branch in the Next.js proxy. Static asset
bypasses, redirects, legacy-upload 404s, and unauthenticated API 401s return
earlier and do not receive these headers. The proxy's JWT precheck does not
verify the live database session or role; see [SECURITY.md](SECURITY.md#api-security).

- `Content-Security-Policy` — per-response nonce for scripts. With
  `NODE_ENV=production`, it omits `unsafe-inline` and `unsafe-eval` from
  `script-src`. `style-src`
  retains `unsafe-inline` because Sonner 2.0.8 injects a runtime style block
  without a nonce; this exception is documented in [SECURITY.md](./SECURITY.md).
  External image hosts are omitted.
  Development adds `unsafe-eval` and localhost/WebSocket sources for React
  debugging and Next.js HMR.
- `Strict-Transport-Security` — 1-year HSTS with preload
- `X-Frame-Options: DENY` — prevents clickjacking
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy` — disables camera, microphone, geolocation, payment

</details>

## Input Validation and Sanitization

- Routes that accept structured input validate it with **Zod schemas** before
  writes; the order relative to authentication, CSRF, and quotas is
  route-specific
- HTML characters escaped on output (XSS prevention)
- SQL injection prevented by parameterized queries throughout — sanitization is defence-in-depth only
- Filename sanitization: alphanumeric, dots, underscores, hyphens only; directory traversal blocked
- Prototype pollution prevention: `__proto__`, `constructor`, `prototype` keys rejected

<details>
<summary>Input Validation reference</summary>

Routes that accept structured input:

1. Validate applicable input with a **Zod schema**; order relative to auth,
   CSRF, and quotas varies by route
2. Sanitize HTML characters where needed before storage
3. Use parameterized queries for database operations

File uploads additionally:

- MIME type checked via magic bytes (not just extension)
- Max file size enforced client- and server-side
- Filename sanitized (alphanumeric, dots, underscores, hyphens only)

</details>

## User Directory and Role Management

The admin panel's Users tab is both a role-limited directory and, for
administrators, a role editor. This matrix is the authorization contract:

| Action                                                  | Student | Moderator                                                             | Admin                                                                                                                              |
| ------------------------------------------------------- | ------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Open the user directory                                 | No      | Yes; name, semester, branch, role, and pseudonymous account reference | Yes; name, email, roll number, semester, branch, and role; an internal target ID is also provided to the admin UI for role updates |
| Assign `student`, `moderator`, or `admin` to an account | No      | No                                                                    | Yes, subject to the last-usable-admin guard                                                                                        |
| Delete an account from the directory                    | No      | No                                                                    | No                                                                                                                                 |

Supported role transitions are assignments among the existing
`student`/`moderator`/`admin` values. Because the schema permits `NULL`, an
admin may assign a supported role to an unassigned legacy profile; `NULL` is
never an accepted destination. Assigning the current role is an idempotent
no-op. An admin may demote any admin only when at least one other usable admin
remains. For this guard, a usable admin is a profile with
`role = 'admin'` joined to an auth user with a confirmed email and an
Argon2id-format password hash. Suspension is stored in `auth.account_access`; the guarded function excludes suspended accounts. Structural eligibility checks cannot detect every externally corrupted hash. Production defaults to requiring email confirmation; the guard
intentionally keeps this confirmed-email requirement even when the explicit
development override `EMAIL_CONFIRMATION_REQUIRED=false` is set. No current
session is required because a confirmed account can sign in again.

The admin user-action endpoint authorizes admins server-side and rechecks the
actor and target inside a serialized database transaction. Role changes,
suspension, and restoration require a bounded reason and write an
`admin_action` audit record in the same transaction. Suspending an account
revokes its sessions atomically; sign-in and new session creation are rejected
until an administrator restores access. Restoring access never recreates old
sessions. Self-suspension and self-demotion are rejected, and usable-admin
eligibility is checked before removing another administrator. The database
function is executable only through the dedicated admin-actions role; neither
the shared application role nor the dedicated role can directly write
`profiles.role` or suspension state. The first-admin seed tool remains a
separate bootstrap path and must continue refusing to promote an existing
non-admin account. Role editing never deletes accounts.

Apply the `20261203_admin_account_actions.sql` migration and configure the
separate `DB_ADMIN_ACTIONS_USER` / `DB_ADMIN_ACTIONS_PASSWORD` before deploying
the new application version. Older application instances cannot perform role
changes after the migration removes the shared role's direct write privilege.
Do not roll back to an application version that does not enforce
`auth.account_access`: it would allow a suspended account to sign in again.
If rollback is unavoidable, keep account sign-in disabled until a compatible
version is restored or suspended accounts are explicitly restored through the
authorized operator path. Do not expose the new role/suspension controls until
all web instances are running code that enforces suspension state.

## PostgreSQL Roles, RLS, and Student Data Boundaries

The deployed Docker Compose and Neon web applications do **not** connect to
PostgreSQL as the signed-in student. All requests use the shared
`campusconnect_app_login`, which inherits the `campusconnect_app` runtime role.
The self-hosted `auth.uid()` function in
`database/init/02_create_auth_schema.sql` always returns `NULL`; requests do
not set a database session identity for it.

Bare local Node.js development can fall back to `DB_USER` when
`DB_APP_USER`/`DB_APP_PASSWORD` are not configured
([`lib/database/client.ts`](../lib/database/client.ts)). The generated local
`.env.template` uses the database owner as `DB_USER`, so that mode does not
demonstrate least-privilege app-role behavior and can bypass RLS as the owner.
Use the restricted app login when validating runtime-role boundaries; the
production configuration rejects a missing app login.

The initial schema contains per-user RLS expressions, but they do not provide
per-student isolation for the shared web login. The runtime-role migration
adds a permissive `FOR ALL` policy with `USING (true)` and `WITH CHECK (true)`
for that role on each RLS-enabled table. PostgreSQL combines permissive
policies with OR, so the shared application role can access any row allowed by
its table grants. RLS is enabled on core application tables, not every table,
and must not be described as isolating one student's rows from another's.

The student boundary is in the application: `requireAuth()` verifies the JWT
against the server-side session and account state; `withAuth()` passes that
verified user ID to the route. Routes then scope reads and writes by that ID,
check ownership/participation, or intentionally serve public data. For
example, assignment reads and writes include `user_id`, rating writes derive
`user_id` from the authenticated session, feedback lists filter student rows
while staff views are role-gated, and claim/message routes verify item owners
or conversation participants. These checks are essential because the web
database role is shared.

Database roles provide service-level least privilege, not per-student
isolation:

| Login / runtime role                                                | Database boundary                                                                                                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campusconnect_app_login` / `campusconnect_app`                     | Shared web-query role with broad table access; cannot change `profiles.role` or suspension state, create roles, or execute the administrator-action function. |
| `campusconnect_cron_login` / `campusconnect_cron`                   | Cleanup-only grants, including execution of cleanup functions; no direct access to profiles or auth tables.                                                   |
| `campusconnect_backup_login` / `campusconnect_backup`               | Read-only backup access, including account-access state; staff action credentials are excluded.                                                               |
| `campusconnect_admin_actions_login` / `campusconnect_admin_actions` | Separate function-only access for `auth.admin_manage_user`; no direct table privileges.                                                                       |
| `DB_OWNER`                                                          | Operator/bootstrap access for migrations and provisioning; never a web-process identity.                                                                      |

Representative application-boundary tests include
[`tests/api/assignments-profile-validation.test.ts`](../tests/api/assignments-profile-validation.test.ts),
[`tests/api/resource-ratings.test.ts`](../tests/api/resource-ratings.test.ts),
[`tests/api/claims.test.ts`](../tests/api/claims.test.ts),
[`tests/api/lost-item-messages-access.test.ts`](../tests/api/lost-item-messages-access.test.ts),
and [`tests/lib/authorization.test.ts`](../tests/lib/authorization.test.ts).
These exercise application checks; they do not prove per-user RLS isolation.
Runtime-role grants are checked separately by
[`scripts/verify-hosted-role.sql`](../scripts/verify-hosted-role.sql) and
[`tests/integration/phase03-database-roles.integration.test.ts`](../tests/integration/phase03-database-roles.integration.test.ts)
against configured PostgreSQL logins.

<details>
<summary>PostgreSQL Roles and Row-Level Security reference</summary>

The deployed web app uses one shared `campusconnect_app_login` for all
signed-in users; it does not establish a per-request PostgreSQL identity. In
the self-hosted schema, `auth.uid()` is a compatibility stub that always
returns `NULL`.
Although the initial schema defines user-scoped RLS policies, the runtime-role
migration adds a permissive `USING (true) WITH CHECK (true)` policy for the
shared application role on each RLS-enabled table. Because permissive policies
are OR-combined, those policies do not isolate students' rows from one another.

Per-student access is enforced by server-side authentication and application
queries: routes use the user ID from the validated JWT/session, add ownership
or participant predicates, and perform staff role checks where needed. Public
resource and lost-item reads remain intentionally public to authenticated app
users. RLS and grants still apply at the database-role boundary: the app role
cannot change `profiles.role` or account suspension state, while cleanup,
backup, and administrator actions use separate restricted logins. See
[Security](SECURITY.md#postgresql-roles-rls-and-student-data-boundaries) for
the role matrix and representative tests.

Bare local Node.js development may instead use `DB_USER` when app-role
credentials are omitted. If that is the database owner, it bypasses normal
RLS enforcement; use the restricted app login when validating role behavior.

</details>

## Security Audit Log

`public.security_audit_log` is written by a limited set of current call sites,
not by every event type declared in `SecurityEventType`:

- The [sign-in route](../app/api/auth/signin/route.ts) writes
  `login_success`, `login_failed` (invalid credentials or unconfirmed email),
  `login_request_invalid`, `login_database_failure`, and
  `login_service_failure`. Successful sign-ins include the account ID, IP, and
  user-agent. Failed sign-ins can include the submitted email in the message
  or metadata; malformed JSON records the IP and a fixed parse-failure reason.
- The [signup route](../app/api/auth/signup/route.ts) writes `signup` for
  both success and failure. Success includes account ID, IP, user-agent, and
  email in the message. Failure includes the IP, a safe error category, and a
  fixed message, not the email.
- Feedback resolution writes `admin_action` through the
  [feedback API](../app/api/admin/feedback/[id]/route.ts); its best-effort
  event includes the operator ID and feedback/status metadata, but no IP or
  user-agent. The
  [account-management function](../database/migrations/20261203_admin_account_actions.sql)
  writes role, suspension, and restoration `admin_action` events in the same
  transaction as the change, with actor, target, reason, and before/after
  state.

Sign-in audit writes and feedback-resolution audit writes are best-effort. Signup awaits its audit insert: a failure can return an error after account creation; the entire HTTP/mail/audit flow is not a single transaction. The account-management SQL
function is the exception: its audit insert and account change commit or roll
back together. Types such as logout, email confirmation, password reset,
rate-limit, CSRF, and unauthorized-access events are defined in the helper
enum, but currently have no database-audit call sites.

The `/admin` audit tab requires an authenticated admin or moderator session
and fetches keyset pages of 200 rows with server-side search and no dedicated date filter. Administrators
receive actor ID, IP, display name, joined account email, and message.
Moderators receive display name and a stable, truncated SHA-256 account
reference instead of the raw ID; they do not receive email, IP, or message.
Neither UI projection includes `user_agent` or `metadata`. Consequently,
email values in failed-login messages are visible to admins through the
message field, but are not included in the moderator projection.

The raw table also contains IP, user-agent, and event metadata. The shared
runtime login `campusconnect_app_login` inherits SELECT, INSERT, UPDATE, and
DELETE privileges on the audit table through `campusconnect_app`; the
read-only `campusconnect_backup` role has SELECT. Trusted code/operators using
those credentials can read more than either UI projection, and the shared
application role is not prevented by its table grants from altering or
deleting audit rows. The cron role can execute the cleanup function but has
no direct audit-table SELECT grant. The
[admin-page field-projection tests](../tests/integration/server-page-access.integration.test.ts)
cover the UI boundary.

`cleanup_old_audit_logs()` deletes rows older than 90 days only when explicitly
invoked. Defining the SQL function does not schedule it. The cleanup worker
defaults `ENABLE_AUDIT_LOG_CLEANUP` to disabled, and the hosted cleanup
workflow explicitly sets it to `false`; the hosted cleanup schedule is
configured separately and its execution is tracked in the runbook. Other
independently enabled worker stages do not require purging audit rows. The
[cleanup-worker tests](../tests/scripts/cleanup-service.test.ts) verify the
disabled default. The disaster-recovery runbook records the 90-day value as
proposed and not approved. The runbook does not name a retention-policy owner;
owner approval is still required, while operations controls the execution
gate. Keep the purge disabled unless that decision is made separately.
Account deletion can also remove an actor's rows because the table's
`user_id` foreign key uses `ON DELETE CASCADE`.

The admin page projects data for each tab rather than returning whole profile,
resource, feedback, lost-item, archive, or audit rows. Moderators do not receive
profile email or roll number, or archive email. Resource and feedback views
receive display names, not owner account IDs. The page access and field
projection are covered by
`tests/integration/server-page-access.integration.test.ts` on disposable
PostgreSQL.

The moderator restrictions are a least-privilege default pending product-owner
confirmation. The one policy decision still needed is whether moderators need
direct identifiers (email, roll number, or IP address) for incident handling;
keep them excluded unless that access is explicitly approved.

<details>
<summary>Security Audit Log reference</summary>

The database currently records selected sign-in and signup outcomes, feedback
resolution, and account role/suspension/restoration actions. The event enum
also defines logout, email-confirmation, password-reset, rate-limit, CSRF, and
unauthorized-access types, but those types do not currently have database
writers. Account role/suspension/restoration events are inserted in the same
transaction as the state change; other application audit failure handling is caller-specific (sign-in and feedback best-effort; signup awaits its insert).

The admin audit tab returns keyset pages of 200 rows with server-side search and no dedicated date filter.
Administrators can see event type/severity/time, actor ID, joined email, IP,
display name, and message. Moderators see event type/severity/time, display
name, and a stable pseudonymous account reference, not raw ID, email, IP, or
message. Neither UI receives user-agent or metadata.
Trusted database access through the application or backup login is broader
than the staff UI projection. See [SECURITY.md](SECURITY.md#security-audit-log)
for the actual writers, stored identifiers, and role details.

The SQL helper deletes rows older than 90 days only when invoked. It is not
scheduled by its definition; the worker's audit-cleanup gate defaults to
disabled and the hosted workflow explicitly passes `false`. The 90-day value
is proposed and not approved, so purge remains disabled pending owner
approval. The runbook does not name the retention-policy owner. The table
also cascades actor-linked rows on account deletion. It is indexed on
event_type, severity, user_id, created_at, and ip_address.

</details>

## Operational Logging

General application logs for auth, mail, database, and private-file operations
record operation/stage, request or run ID where available, safe error category,
and relevant count/duration. They do not include recipient addresses, auth
tokens, signed URLs, SQL text or parameters, connection credentials, private
storage keys, file contents, or provider error messages/stacks. SMTP failures
retain a generated send request ID and sanitized error code; database failures
retain the SQL operation and safe SQLSTATE/category; cleanup retains run ID,
stage, retry counts, result counts, and allowlisted provider/database codes.
Backup-set IDs remain in backup maintenance logs so operators can locate a
specific local backup set.

The access-controlled `security_audit_log` is separate from general logs.
Audit records intentionally retain event type/severity and, when needed for
authorized investigation, account ID, IP address, user-agent, metadata, and
message fields. Some authentication events include a validated normalized
email address in the audit message or metadata; signup failures retain only a
fixed error category, not provider or database details. Trusted database
operators can access the raw audit record. In `/admin`, administrators can
correlate authorized account, email, IP, and event-message fields; moderators
receive the restricted pseudonymous projection described above. User-agent and
free-form metadata are not serialized to either admin-page client view.

## API Security

There is no single handler pipeline. The root [proxy](../proxy.ts) first
handles matched paths. `/` and its auth-page/API allowlist bypass the proxy's
JWT precheck; the API allowlist includes sign-in, signup, confirmation,
confirmation resend, password-reset paths, and `/api/health` (including
`/api/health/ready` through prefix matching). This only allows the request to
reach its handler: link-token endpoints still verify their submitted token.
For other matched paths, the proxy verifies the JWT signature and required
claims but does not query the session table or profile role.

Handler authentication is separate. `requireAuth()` calls
`getUserFromToken()`, which checks the matching, unexpired `auth.sessions` row
and rejects suspended accounts. `requireRole()` then reads the current role
from `profiles`. For example, `/api/admin/feedback/[id]` accepts admin or
moderator via `withAdminAuth()`, while `/api/admin/users/[id]` performs a
separate exact-admin check after `withAuth()`.

Representative route order after the proxy:

- `POST /api/assignments`: CSRF wrapper → database-backed `withAuth()` →
  body/schema validation → account quota → user-scoped insert.
- `POST /api/claims`: CSRF wrapper → body/schema validation →
  `withAuthenticatedRateLimit()` (session check and quota) → transaction with
  owner/claimant checks.
- `POST /api/auth/signin`: public proxy path → IP rate limit → handler
  validation/sign-in; no CSRF wrapper or pre-existing session is required.
- `POST /api/analytics/vitals`: protected proxy JWT precheck →
  database-backed session check and quota → body validation; no CSRF wrapper.

Ownership is likewise route-specific, not a universal middleware step.
Assignment updates/deletes constrain SQL by both ID and `user_id`;
`verifyResourceOwnershipOrAdmin()` is used by resource update/delete routes;
lost-item and claim routes use their own owner/participant checks. The
`verifyOwnership()` name in older prose is not an implemented helper.
Database roles and RLS remain additional service boundaries; they do not
replace these per-request checks under the shared app login. Representative
tests include
[`auth-middleware.test.ts`](../tests/lib/auth-middleware.test.ts),
[`middleware-api-auth.test.ts`](../tests/middleware-api-auth.test.ts), and
route-specific ownership and CSRF suites.

Error responses never expose stack traces or internal schema details.

## Lost-item Claim and Message State

The [claim/message migration](../database/migrations/20261202_phase07_claim_message_state.sql)
enforces claim resolution and message eligibility in PostgreSQL as well as in
the API. Approving a claim marks the item claimed and rejects remaining pending
claims in the same transaction. Message inserts from rejected claimants,
non-claimants, or senders after item expiry are rejected by the database, so an
older application instance cannot bypass the write checks. Rejected claimants
retain read access to existing conversation history; reads do not consume or
modify that history.

Apply the forward migration before routing traffic to the new application
version. During a mixed-version rollout, database checks prevent old message
handlers from writing to closed conversations. Older approval handlers still
get database-enforced claim resolution, but may not create the newer rejection
notices; deploy the new handler promptly for consistent notifications.

The migration is forward-only. For an application rollback, retain the database
triggers and roll back only to a version that tolerates their rejected writes.
Do not restore the previous database functions or remove these triggers; doing
so would re-enable rejected-claimant messaging. If the old application cannot
tolerate rejected writes, keep the affected write endpoints disabled until the
fixed application is restored.

## File Upload Security

- Client validates MIME type and file size before upload
- Server checks magic bytes (not just extension) before accepting
- New files are stored in a private filesystem volume and served through
  authenticated API routes with `private, no-store` cache headers
- Filename sanitized before storage

## Security Checklist

### Pre-deployment

- [ ] `JWT_SECRET` meets `lib/auth/jwt-secret.ts` validation; generate it with the tracked secret generator rather than assuming characters equal bits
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

## Related Documentation

- [Security Features](SECURITY.md) — feature-level security summary
- [Architecture](ARCHITECTURE.md) — security layers diagram

## Limiter implementation and evidence boundaries

The source constants in `lib/rate-limit.ts` and
`lib/security/rate-limit.ts` govern two distinct implementations:

| Store                  | Key and admission                                                                                                | Capacity and expiry                                                                          | Failure contract                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Account `apiLimiter`   | Verified account plus operation, from `lib/api-utils.ts`; target ID and request IP do not partition an operation | 10,000 live keys, first-hit 60-second fixed windows; inline reclamation and one-minute sweep | Quota or new-key capacity rejection gives 429 with Retry-After; existing live counters remain              |
| Anonymous shared pool  | Pathname plus normalized trusted address; query string ignored; paths over 256 characters hashed                 | 10,000 live keys, route-configured windows; inline reclamation and five-minute sweep         | Missing production identity or new-key capacity rejection gives 503; exhausted established quota gives 429 |
| Anonymous sign-in pool | Address only, independent of shared path pool                                                                    | 5,000 live keys, 5 attempts per 15-minute window                                             | Shared-pool pressure cannot consume sign-in capacity; sign-in exhaustion still rejects                     |

The account class and anonymous factory each use a Map plus indexed expiry
min-heap. Admission bookkeeping is synchronous before any awaited handler;
this avoids same-process async oversubscription but does not coordinate
processes. They do not evict active counters to make room. Memory cardinality
is bounded, not a guarantee against every CPU/input/connection attack. The
account limiter increments admitted requests; the anonymous limiter also counts
denied attempts. Fixed windows can permit adjacent-boundary bursts. The unused
`authLimiter` has 100 keys/15-minute windows; unused presets do not determine
actual route quotas. Resource PATCH/DELETE share `resource-mutation`; ratings
POST/PATCH share `resource-rating`; lost-item PATCH/DELETE share their operation.
The current password-change caller is 5/minute. Staff action-password checks
add an independent 5/minute account bucket to the route's operation quota.

IPv4 is keyed exactly; mapped IPv6 normalizes to IPv4; native IPv6 groups by
/64. Campus NAT users share anonymous quotas, while authenticated account
operations remain isolated. The selected header is validated as one IP, but
validation cannot prove who supplied it. Live replica count, public ingress
replacement and private-ingress restrictions remain unverified. A direct
untrusted path carrying a spoofed selected header would defeat that identity
assumption; repository configuration alone does not prove such a path exists.

`RateLimiter.getStatus` deletes expired entries on read and returns a fresh
`{count,resetAt}` snapshot. Callers cannot mutate internal keys/heap records
through the returned object. Tests reproduced stale/mutable helper behavior
before its correction. No application route calling that status helper was
identified, so this is not evidence of a production authentication bypass.

Counters clear on restart and remain independent in separate Node processes.
No Redis, persistent quota table or distributed lock is implemented. Retaining
the simpler implementation is conditional on current requirements; revisit
it if verified multi-process deployment or restart-resistant aggregate abuse
quotas require shared atomic state. Representative tests are
`tests/lib/rate-limit.test.ts`, `tests/lib/security-rate-limit.test.ts`, and
`tests/api/authenticated-rate-limit.test.ts` (mocked authenticated identity).

### Independent-process reproduction

In an isolated checkout after `npm ci`, save this diagnostic locally as
`limiter-probe.cjs` and run `node limiter-probe.cjs`. It loads the actual
TypeScript modules with the installed compiler, not a rewritten limiter.
Each child accepts the first request and rejects the second at a synthetic
limit of one. Distinct PIDs and fresh first admissions show process isolation
and restart reset, not service-wide quota enforcement. It uses no database,
production header or real account. The loader hook is diagnostic-only.

```javascript
const { spawnSync } = require("node:child_process");
const code = String.raw`
 const fs = require('node:fs');
 const Module = require('node:module');
 const ts = require('typescript');
 const resolve = Module._resolveFilename;
 Module._resolveFilename = function(name, ...args) {
   return resolve.call(this, name === '@/lib/security/rate-limit'
     ? process.cwd() + '/lib/security/rate-limit.ts' : name, ...args);
 };
 require.extensions['.ts'] = (mod, file) => mod._compile(
   ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions:{
     module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022,
     esModuleInterop:true
   }}).outputText, file);
 const {RateLimiter} = require('./lib/rate-limit.ts');
 const {createAnonymousRateLimiter} = require('./lib/security/rate-limit.ts');
 const {NextRequest} = require('next/server');
 (async () => {
   const account = new RateLimiter({interval:60000, uniqueTokenPerInterval:2});
   const anonymous = createAnonymousRateLimiter({shared:2, signIn:2});
   const request = new NextRequest('http://localhost/api/auth/signin', {
     headers:{'x-campusconnect-client-ip':'192.0.2.200'}
   });
   const policy = {windowMs:60000, maxRequests:1};
   console.log(JSON.stringify({pid:process.pid,
     account:[await account.check('synthetic-account',1),
              await account.check('synthetic-account',1)],
     anonymous:[anonymous.checkRateLimit(request,policy,'sign-in'),
                anonymous.checkRateLimit(request,policy,'sign-in')]}));
   account.destroy();
 })().catch(() => {process.exitCode=1;});
`;
for (let i = 0; i < 3; i++) {
  const child = spawnSync(process.execPath, ["-e", code], {
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "test", TRUSTED_CLIENT_IP_SOURCE: "" },
  });
  if (child.status !== 0) throw new Error("Diagnostic child failed");
  process.stdout.write(child.stdout);
}
```

The historical experiment used two independent children with the same keys;
the third child here explicitly repeats fresh startup. Same-process factory
isolation and module reload tests are separate evidence. Passing these probes
does not establish live ingress configuration or production replica count.

## Control coverage and limitations

Authentication uses `sub`, `email`, `jti`, `iat` and `exp` JWT claims and an
HS256-only verifier (`lib/auth/jwt-only.ts`), followed by a live session digest
lookup and suspension check. Expiry defaults to 30 days in
`lib/auth/self-hosted.ts`; no sliding refresh is implemented. Password policy
requires at least eight characters plus upper/lowercase, digit and a supported
special character (`lib/auth/password-validation.ts`). Link tokens use 32
random bytes/64 hexadecimal characters, with 24-hour confirmation and one-hour
recovery intervals. These are source constants, not measured resistance claims.
Public auth parsers bound JSON/form bytes to 64 KiB in
`lib/auth/request-body.ts`, with 400 malformed and 413 oversized responses.
Other handler body bounds differ; do not infer universal 64 KiB parsing.

CSRF cookies last 24 hours and use 32 random bytes in
`lib/security/csrf-tokens.ts`. Double-submit comparison requires cookie/header
agreement on wrapped mutations; it does not protect a compromised browser or
replace authorization. SQL parameters protect data values; static SQL
identifiers remain implementation-controlled. React text rendering escapes
markup, but that is not blanket sanitization of every possible HTML sink.
File signature checks are format validation, not antivirus or content safety.

Real PostgreSQL session revocation, role, account action, private upload and
server-page tests establish their specific database paths. Mocked API tests
establish error ordering/serialization under supplied dependencies. Browser
tests establish selected user flows and headers in disposable Chromium.
`npm audit` scans known dependency advisories; zero findings does not certify
the application. [Testing](TESTING_FRAMEWORK.md) records exact populations and
coverage denominators. Production storage policy, TLS/ingress effective
settings and every possible concurrent schedule remain outside that evidence.
