# Security Testing Guide

- [1. CSRF Protection](#1-csrf-protection) · [2. Rate Limiting](#2-rate-limiting) · [3. Authentication Required](#3-authentication-required)
- [4. IDOR Prevention](#4-idor-prevention) · [5. Input Validation (XSS)](#5-input-validation-xss) · [6. SQL Injection Prevention](#6-sql-injection-prevention)
- [7. Admin Page and API Protection](#7-admin-page-and-api-protection) · [8. Security Audit Log](#8-security-audit-log) · [9. Operational Log Redaction](#9-operational-log-redaction)
- [10. Argon2id Hash Verification](#10-argon2id-hash-verification) · [11. Password Reset Token Expiry](#11-password-reset-token-expiry) · [Signup Data Preservation and Coverage](#signup-data-preservation-and-coverage)
- [Route-Specific Write Validation](#route-specific-write-validation) · [Automated Security Tests](#automated-security-tests) · [Related Documentation](#related-documentation)

> How to verify that CampusConnect's security measures are working correctly

Use the isolated PowerShell/PostgreSQL procedure in
[Testing](TESTING_FRAMEWORK.md) before running state-changing examples.
Shell loops below are Bash examples retained for reference, not verified
PowerShell syntax. In production-mode Compose, anonymous auth checks need
the selected trusted identity: default `X-CampusConnect-Client-IP`, or
`CF-Connecting-IP` in Render mode. Supply a reserved synthetic identity only
to a private disposable loopback test, as the browser runner does; production
ingress must overwrite client values and restrict alternate paths. Without
an identity the limiter returns 503 before handler validation, not the
401/429 sequence below. Use a fresh process/identity for each quota experiment.
NAT neighbors can share anonymous counters. Account operations use separate
verified account/operation keys. See [limiter details](SECURITY.md#limiter-implementation-and-evidence-boundaries).

Manual SQL examples using `campusconnect-db` are historical illustrative
container names. Discover the disposable ID with `docker compose -p <test-project>
ps -q db` and supply the generated fixture's actual role/database. Do not run
them against a similarly named development or hosted database. Passing a
manual sample is evidence for that case only, not comprehensive security proof.

---

## 1. CSRF Protection

Run these checks only against a local disposable environment with a synthetic
test account. Protected-route examples require a valid session cookie, a matching HttpOnly CSRF cookie and request header. Do not copy token values into logs or use production accounts or
tokens.

### Verify CSRF cookies are provisioned

Open `/auth/login` locally and inspect cookie names/attributes in browser
DevTools without copying their values. On the proxy continuation branch, the
response provisions `csrf_token` (HttpOnly) and `csrf_token_value` (readable),
both with `SameSite=Lax`. The proxy does not validate mutation headers.

### Test CSRF enforcement (should fail without token)

```bash
curl -X POST http://localhost:3000/api/resources \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=$SESSION" \
  -d '{"title":"test"}'
```

Use a valid local test session in `$SESSION` but omit the CSRF cookies and
header. Expected: `403 Forbidden` — `{ "error": "Invalid or missing CSRF
token" }`.

### Test CSRF with valid tokens

```bash
# Set these shell variables from a local test session/cookie jar. Both cookie
# values are the same token; do not print or commit them.
curl -X POST http://localhost:3000/api/resources \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=$SESSION; csrf_token=$CSRF_TOKEN; csrf_token_value=$CSRF_TOKEN" \
  -H "x-csrf-token: $CSRF_TOKEN" \
  -d '{"title":"test"}'
```

Expected: The request passes the CSRF check; this deliberately incomplete
resource body may still be rejected by handler validation. A valid CSRF token
does not bypass authentication, schema, quota, or ownership checks.

---

## 2. Rate Limiting

### Login rate limit (5 per 15 min)

```bash
for i in {1..6}; do
  curl -s -o /dev/null -w "Attempt $i: %{http_code}\n" \
    -X POST http://localhost:3000/api/auth/signin \
    -H "Content-Type: application/json" \
    -d '{"email":"test@test.com","password":"wrong"}'
done
```

Expected:

- Attempts 1–5: `401 Unauthorized`
- Attempt 6: `429 Too Many Requests` with `Retry-After` header

### Signup rate limit (3 per hour)

```bash
for i in {1..4}; do
  curl -s -o /dev/null -w "Attempt $i: %{http_code}\n" \
    -X POST http://localhost:3000/api/auth/signup \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"test$i@test.com\",\"password\":\"Test123!@#\",\"name\":\"Test $i\"}"
done
```

Expected: Attempt 4 returns `429`.

---

## 3. Authentication Required

```bash
# Without session cookie — should be rejected
curl -X GET http://localhost:3000/api/auth/session \
  -H "Content-Type: application/json"
```

Expected: `401 Unauthorized`. `/api/resources` has POST only. The session
handler returns `{ "error": "No active session" }` without a cookie; a
matched proxy rejection can occur before that handler.

---

## 4. IDOR Prevention

Attempt to access another user's resource by ID:

```bash
curl -X DELETE http://localhost:3000/api/assignments/OTHER_USER_ASSIGNMENT_ID \
  -H "Cookie: campusconnect_session=$SESSION; csrf_token=$CSRF_TOKEN; csrf_token_value=$CSRF_TOKEN" \
  -H "x-csrf-token: $CSRF_TOKEN"
```

Replace `OTHER_USER_ASSIGNMENT_ID` with the UUID of an existing assignment
owned by another synthetic test user. Expected: `404 Not Found` (same response
as non-existent).

---

## 5. Input Validation (XSS)

```bash
curl -X POST http://localhost:3000/api/feedback \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=$SESSION; csrf_token=$CSRF_TOKEN; csrf_token_value=$CSRF_TOKEN" \
  -H "x-csrf-token: $CSRF_TOKEN" \
  -d '{"type":"bug","subject":"<script>alert(1)</script>","description":"Synthetic XSS rendering check.","priority":"medium"}'
```

Expected: With a valid synthetic session and unused local quota, the request
passes validation. When displayed as text by React, the markup is escaped; the
server does not interpret or execute it.

---

## 6. SQL Injection Prevention

```bash
curl --get --data-urlencode "search='; DROP TABLE resources; --" \
  http://localhost:3000/resources \
  -H "Cookie: campusconnect_session=$SESSION"
```

Use a valid synthetic session. Expected: a normal rendered page; the search
string is treated literally by the parameterized query.

---

## 7. Admin Page and API Protection

```bash
# With a valid synthetic student session, request the actual admin page
curl -i http://localhost:3000/admin \
  -H "Cookie: campusconnect_session=$STUDENT_SESSION"
```

Expected: redirect to `/dashboard` before the page issues any admin-data
queries. The corresponding page test is
[`admin-page.test.tsx`](../tests/app/admin-page.test.tsx).

For the API role boundary, use a student session and valid local CSRF values:

```bash
curl -X PUT http://localhost:3000/api/admin/users/00000000-0000-4000-8000-000000000001 \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=$STUDENT_SESSION; csrf_token=$CSRF_TOKEN; csrf_token_value=$CSRF_TOKEN" \
  -H "x-csrf-token: $CSRF_TOKEN" \
  -d '{"action":"suspend","reason":"synthetic security test"}'
```

Expected: `403 Forbidden` before the restricted account action is invoked.
Use only a disposable local account; do not run the example in production.

---

## 8. Security Audit Log

The audit log records selected sign-in/signup outcomes and staff actions; it
does not record CSRF failures, rate-limit rejections, or generic unauthorized
requests. Verify only events actually produced by the test run:

```bash
docker exec campusconnect-db psql -U campusconnect -d campusconnect \
  -c "SELECT event_type, severity, ip_address, created_at FROM security_audit_log ORDER BY created_at DESC LIMIT 10;"
```

Expected: Depending on the local actions, rows may include `login_failed`,
`login_success`, `signup`, and staff `admin_action` events. CSRF failures and
rate-limit rejections do not create rows in this table.

---

## 9. Operational Log Redaction

Run the focused synthetic-marker checks:

```bash
npm test -- tests/lib/logger-safe.test.ts tests/lib/email-transport.test.ts tests/lib/database-client-logging.test.ts tests/lib/private-file-storage.test.ts tests/lib/file-validation.test.ts tests/lib/error-reporting.test.ts tests/lib/security-audit-log.test.ts tests/lib/generate-secrets.test.ts tests/api/auth-signin-route.test.ts tests/api/auth-signup-route.test.ts tests/api/auth-confirmation.test.ts tests/api/auth-password-reset-request.test.ts tests/api/auth-resend-confirmation.test.ts tests/api/claims.test.ts tests/api/lost-item-messages-access.test.ts tests/api/assignments-profile-validation.test.ts tests/api/resource-ratings.test.ts tests/api/private-upload-failure.test.ts tests/scripts/cleanup-service.test.ts tests/scripts/seed-admin-logging.test.js
```

Expected: test logs contain operation/stage, request or run IDs, safe error
categories, and counts where applicable, but no synthetic addresses, passwords,
tokens, signed URLs, SQL parameters, connection strings, storage paths, file
contents, or provider error messages. Do not use production values in this
check. Audit-table attributes are intentionally tested separately because
they are access-controlled records, not general application logs.

---

## 10. Argon2id Hash Verification

```bash
docker exec campusconnect-db psql -U campusconnect -d campusconnect \
  -c "SELECT LEFT(encrypted_password, 15) AS hash_prefix FROM auth.users LIMIT 1;"
```

Expected: Prefix starts with `$argon2id$` — confirms Argon2id (not bcrypt `$2b$`).

---

## 11. Password Reset Token Expiry

Generate a reset token, wait 61 minutes, then attempt to use it:

Submit a synthetic token and policy-valid `password` to
`POST /api/auth/reset-password/confirm`. Expected: `400 Bad Request` —
`{ "error": "Invalid or expired reset token" }`. This response does not
distinguish expiry from invalidity. `resetPassword` in
`lib/auth/self-hosted.ts` checks the configured one-hour recovery interval.

---

## Signup Data Preservation and Coverage

Email normalization is trim plus lowercase. Signup, signin, confirmation resend,
and password recovery validate the normalized address against the supported
`auth.users.email_format`; unsupported characters are rejected rather than
removed. Names, branches, and roll numbers are stored as submitted (apart from
the signup form's existing surrounding-whitespace trim for name and roll
number). HTML email output escapes names at render time; plain-text mail remains
readable.

The default `npm run test:ci` runs the email-normalization and welcome-email
escaping tests. Existing `tests/api/auth-signup-route.test.ts` tests conflict
and mail-failure handling, but mocks the auth service, email service, audit
logger, and rate limiter, so it does not verify stored values or the profile
trigger. It uses the real normalization and validation code.

The CI job's **Disposable PostgreSQL integration suites** runs
`tests/integration/auth-signup-preservation.integration.test.ts` with the real
signup route, normalization/validation, auth service, audit-log insert, and
profile trigger. Only Nodemailer's SMTP transport is mocked. The test verifies
the stored auth metadata/profile values and outgoing recipients for two
different valid addresses that the former sanitizer collapsed. Run it only
against a disposable local database with the production init scripts loaded:

```powershell
$env:PHASE01_INTEGRATION_DB = "true"
npx jest --runInBand --runTestsByPath tests/integration/auth-signup-preservation.integration.test.ts
```

### Read-only historical inventory

This query lists account IDs and flags, not names or email addresses, for
metadata/profile values that may contain HTML entities written by the old
signup sanitizer. It is read-only and does not decode or modify records:

```sql
SELECT u.id,
       COALESCE(u.raw_user_meta_data ->> 'name', '') ~ '&(amp|lt|gt|quot|#x27|#x2F);' AS metadata_name_encoded,
       COALESCE(p.name, '') ~ '&(amp|lt|gt|quot|#x27|#x2F);' AS profile_name_encoded,
       COALESCE(u.raw_user_meta_data ->> 'roll_number', '') ~ '&(amp|lt|gt|quot|#x27|#x2F);' AS metadata_roll_number_encoded,
       COALESCE(p.roll_number, '') ~ '&(amp|lt|gt|quot|#x27|#x2F);' AS profile_roll_number_encoded,
       COALESCE(u.raw_user_meta_data ->> 'branch', '') ~ '&(amp|lt|gt|quot|#x2F);' AS metadata_branch_encoded,
       COALESCE(p.branch, '') ~ '&(amp|lt|gt|quot|#x2F);' AS profile_branch_encoded
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE COALESCE(u.raw_user_meta_data ->> 'name', '') ~ '&(amp|lt|gt|quot|#x27|#x2F);'
   OR COALESCE(p.name, '') ~ '&(amp|lt|gt|quot|#x27|#x2F);'
   OR COALESCE(u.raw_user_meta_data ->> 'roll_number', '') ~ '&(amp|lt|gt|quot|#x27|#x2F);'
   OR COALESCE(p.roll_number, '') ~ '&(amp|lt|gt|quot|#x27|#x2F);'
   OR COALESCE(u.raw_user_meta_data ->> 'branch', '') ~ '&(amp|lt|gt|quot|#x2F);'
   OR COALESCE(p.branch, '') ~ '&(amp|lt|gt|quot|#x2F);'
ORDER BY u.created_at;
```

Lost email punctuation cannot be reconstructed from current stored addresses:
the old sanitizer discarded the original distinction. Identifying possible
email collisions requires read-only comparison with a trustworthy source that
retained the original submitted addresses. Do not infer missing characters,
bulk-decode names, or rewrite accounts.

The email-format migration broadens the auth table constraint to accept the
apostrophe local-part already accepted by the signup validator. Apply that
migration before deploying the updated application. It does not rewrite
existing rows. Keep the broadened constraint if rolling back the application;
an older application version still strips apostrophes during signup, so it
should not serve signup traffic after rollback without that behavior being
disabled or fixed.

## Route-Specific Write Validation

The resource PATCH, lost-item PATCH, claim create/decision, profile PATCH, and
message POST handlers validate request shapes before their write queries (and,
for claim creation, before rate limiting). PATCH schemas preserve omitted
fields, allow `null` only for intentionally nullable fields, and reject empty
updates and unknown keys. Database transactions still enforce ownership,
claim/item state, and asset attachment rules.

The default `npm run test:ci` suite runs `tests/lib/validation.test.ts` and the
route tests in `tests/api/claims.test.ts`,
`tests/api/lost-item-messages-access.test.ts`, and
`tests/api/assignments-profile-validation.test.ts`. These cover accepted and
invalid request shapes, null/omission behavior, and early rejection; mocked
database calls mean they do not prove persisted state.

The CI **Disposable PostgreSQL integration suites** job verifies real route
and database behavior in `tests/integration/private-uploads-postgres.integration.test.ts`
(resource/lost-item/profile updates, including unchanged rows and managed
image state on rejection) and
`tests/integration/phase07-conversations-postgres.integration.test.ts`
(claim creation/decisions and message writes against database state). These
suites require the disposable PostgreSQL target and are not run by the default
Jest command alone.

---

## Automated Security Tests

Run the full security test suite:

```bash
npm test -- tests/security/
```

The current security tests are under `tests/security/`; run the suite to see the
test count for the current checkout. Coverage includes input handling,
authorization, CSRF, and file access.

---

## Related Documentation

- [Security](SECURITY.md) — implementation details
- [Security Features](SECURITY.md) — OWASP Top 10 coverage
- [Security](SECURITY.md) — security implementation notes
