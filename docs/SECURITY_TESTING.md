# Security Testing Guide

> How to verify that CampusConnect's security measures are working correctly

---

## 1. CSRF Protection

### Verify CSRF token is generated

```bash
curl -v http://localhost:3000/auth/login 2>&1 | grep -i csrf
```

Expected: Response includes `Set-Cookie: csrf_token=...` and `Set-Cookie: csrf_token_value=...`

### Test CSRF enforcement (should fail without token)

```bash
curl -X POST http://localhost:3000/api/resources \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=valid_token" \
  -d '{"title":"test"}'
```

Expected: `403 Forbidden` — `{ "error": "Invalid CSRF token" }`

### Test CSRF with valid token (should pass)

```bash
# Read csrf_token_value cookie, then:
curl -X POST http://localhost:3000/api/resources \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=valid; csrf_token_value=TOKEN" \
  -H "x-csrf-token: TOKEN" \
  -d '{"title":"test"}'
```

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
curl -X GET http://localhost:3000/api/resources \
  -H "Content-Type: application/json"
```

Expected: `401 Unauthorized`

---

## 4. IDOR Prevention

Attempt to access another user's resource by ID:

```bash
curl -X DELETE http://localhost:3000/api/assignments/OTHER_USER_ASSIGNMENT_ID \
  -H "Cookie: campusconnect_session=YOUR_SESSION" \
  -H "x-csrf-token: YOUR_TOKEN"
```

Expected: `404 Not Found` (same response as non-existent — prevents enumeration)

---

## 5. Input Validation (XSS)

```bash
curl -X POST http://localhost:3000/api/feedback \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=valid; csrf_token_value=TOKEN" \
  -H "x-csrf-token: TOKEN" \
  -d '{"title":"<script>alert(1)</script>","description":"test","category":"bug"}'
```

Expected: Request accepted (validation passes), but the `<script>` tag is HTML-escaped when rendered. The server does not execute it.

---

## 6. SQL Injection Prevention

```bash
curl -X GET "http://localhost:3000/api/resources?search='; DROP TABLE resources; --" \
  -H "Cookie: campusconnect_session=valid"
```

Expected: Normal response — parameterized queries make the injection string a literal search term.

---

## 7. Admin Route Protection

```bash
# With a student session — should be blocked
curl -X GET http://localhost:3000/api/admin/users \
  -H "Cookie: campusconnect_session=STUDENT_SESSION"
```

Expected: `403 Forbidden`

---

## 8. Security Audit Log

After running any of the above tests, verify events are logged:

```bash
docker exec campusconnect-db psql -U campusconnect -d campusconnect \
  -c "SELECT event_type, severity, ip_address, created_at FROM security_audit_log ORDER BY created_at DESC LIMIT 10;"
```

Expected: Rows for `login_failed`, `rate_limit_exceeded`, `csrf_token_invalid`, etc.

---

## 9. Argon2id Hash Verification

```bash
docker exec campusconnect-db psql -U campusconnect -d campusconnect \
  -c "SELECT LEFT(encrypted_password, 15) AS hash_prefix FROM auth.users LIMIT 1;"
```

Expected: Prefix starts with `$argon2id$` — confirms Argon2id (not bcrypt `$2b$`).

---

## 10. Password Reset Token Expiry

Generate a reset token, wait 61 minutes, then attempt to use it:

Expected: `400 Bad Request` — `{ "error": "Reset token has expired" }`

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
- [Security Features](SECURITY_FEATURES.md) — OWASP Top 10 coverage
- [Security](SECURITY.md) — security implementation notes
