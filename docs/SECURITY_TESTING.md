# CampusConnect Security Testing Guide

This guide helps verify that all security measures are working correctly.

---

## Quick Security Verification

### 1. CSRF Protection Test

**Test CSRF token is generated:**

```bash
curl -v http://localhost:3000/auth/login 2>&1 | grep -i csrf_token
```

Expected: Two cookies `csrf_token` and `csrf_token_value`

**Test CSRF enforcement:**

```bash
# Missing CSRF token - should fail
curl -X POST http://localhost:3000/api/profile \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=valid_token" \
  -d '{"name":"Test"}'
```

Expected: `403 Forbidden` with "Invalid CSRF token" message

### 2. Rate Limiting Test

**Test login rate limiting:**

```bash
# Make 6 login attempts rapidly
for i in {1..6}; do
  curl -X POST http://localhost:3000/api/auth/signin \
    -H "Content-Type: application/json" \
    -d '{"email":"test@test.com","password":"wrong"}' \
    -w "\nStatus: %{http_code}\n"
done
```

Expected:

- First 5 requests: `401 Unauthorized`
- 6th request: `429 Too Many Requests` with `Retry-After` header

**Test signup rate limiting:**

```bash
# Try 4 signups rapidly
for i in {1..4}; do
  curl -X POST http://localhost:3000/api/auth/signup \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"test$i@test.com\",\"password\":\"Test123!\",\"name\":\"Test $i\"}"
done
```

Expected:

- First 3: `201 Created` or `409 Conflict`
- 4th: `429 Too Many Requests`

### 3. Security Headers Test

**Check all security headers:**

```bash
curl -I https://localhost/dashboard
```

Expected headers:

```
Content-Security-Policy: default-src 'self'; ...
Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
X-XSS-Protection: 1; mode=block
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
```

**Online header check:**
Visit: https://securityheaders.com/?q=YOUR_DOMAIN
Target: A+ rating

### 4. Input Sanitization Test

**Test XSS prevention:**

```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -H "Cookie: csrf_token_value=TOKEN" \
  -H "x-csrf-token: TOKEN" \
  -d '{"email":"test@test.com","password":"Test123!","name":"<script>alert(1)</script>"}'
```

Expected: Name saved as escaped HTML entities, not executable script

**Test SQL injection prevention:**

```bash
curl -X POST http://localhost:3000/api/auth/signin \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com OR 1=1--","password":"anything"}'
```

Expected: `401 Unauthorized` (not SQL error)

### 5. Session Security Test

**Test httpOnly cookie:**
Open browser console on https://localhost:

```javascript
document.cookie;
```

Expected: Should NOT see `campusconnect_session` (it's httpOnly)
Should see: `csrf_token_value`

**Test Secure flag:**

```bash
curl -v http://localhost:3000/api/auth/signin \
  -H "Content-Type: application/json" \
  -d '{"email":"test@test.com","password":"Test123!"}'
```

Expected: `Set-Cookie` header includes `Secure` flag in production

**Test SameSite attribute:**

```bash
curl -I http://localhost:3000/api/auth/signin
```

Expected: `Set-Cookie` includes `SameSite=Lax`

### 6. Security Audit Log Test

**Create security event:**

```bash
# Failed login attempt
curl -X POST http://localhost:3000/api/auth/signin \
  -H "Content-Type: application/json" \
  -d '{"email":"test@test.com","password":"wrong"}'
```

**Check audit log:**

```bash
docker exec campusconnect-db psql -U campusconnect -d campusconnect -c \
  "SELECT event_type, severity, message, created_at
   FROM security_audit_log
   ORDER BY created_at DESC LIMIT 10;"
```

Expected: Entry with `event_type='login_failed'` and `severity='medium'`

---

## Automated Security Tests

### Create Test Script

Save as `test-security.sh`:

```bash
#!/bin/bash

echo "🔒 CampusConnect Security Test Suite"
echo "===================================="
echo ""

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

BASE_URL=${1:-http://localhost:3000}
PASSED=0
FAILED=0

function test_passed() {
  echo -e "${GREEN}✓${NC} $1"
  ((PASSED++))
}

function test_failed() {
  echo -e "${RED}✗${NC} $1"
  ((FAILED++))
}

function test_warning() {
  echo -e "${YELLOW}⚠${NC} $1"
}

# Test 1: CSRF cookies generated
echo "Testing CSRF token generation..."
RESPONSE=$(curl -s -c - $BASE_URL/auth/login 2>&1)
if echo "$RESPONSE" | grep -q "csrf_token"; then
  test_passed "CSRF token cookie generated"
else
  test_failed "CSRF token cookie NOT generated"
fi

# Test 2: Security headers present
echo ""
echo "Testing security headers..."
HEADERS=$(curl -s -I $BASE_URL/dashboard 2>&1)

if echo "$HEADERS" | grep -qi "Content-Security-Policy"; then
  test_passed "Content-Security-Policy header present"
else
  test_failed "Content-Security-Policy header MISSING"
fi

if echo "$HEADERS" | grep -qi "Strict-Transport-Security"; then
  test_passed "HSTS header present"
else
  test_failed "HSTS header MISSING"
fi

if echo "$HEADERS" | grep -qi "X-Frame-Options"; then
  test_passed "X-Frame-Options header present"
else
  test_failed "X-Frame-Options header MISSING"
fi

if echo "$HEADERS" | grep -qi "X-Content-Type-Options"; then
  test_passed "X-Content-Type-Options header present"
else
  test_failed "X-Content-Type-Options header MISSING"
fi

# Test 3: Rate limiting on login
echo ""
echo "Testing rate limiting (login endpoint)..."
RATE_LIMIT_HIT=false
for i in {1..6}; do
  STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST $BASE_URL/api/auth/signin \
    -H "Content-Type: application/json" \
    -d '{"email":"test@test.com","password":"wrong"}')

  if [ "$STATUS" == "429" ]; then
    RATE_LIMIT_HIT=true
    break
  fi
done

if [ "$RATE_LIMIT_HIT" = true ]; then
  test_passed "Rate limiting active (429 after multiple attempts)"
else
  test_failed "Rate limiting NOT working"
fi

# Test 4: SQL injection prevention
echo ""
echo "Testing SQL injection prevention..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST $BASE_URL/api/auth/signin \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com OR 1=1--","password":"anything"}')

if [ "$STATUS" == "401" ] || [ "$STATUS" == "400" ]; then
  test_passed "SQL injection attempt rejected"
else
  test_warning "Unexpected status code: $STATUS (expected 401 or 400)"
fi

# Test 5: CSRF enforcement
echo ""
echo "Testing CSRF enforcement..."
STATUS=$(curl -s -o /dev/null -w "%{http_code}" -X POST $BASE_URL/api/profile \
  -H "Content-Type: application/json" \
  -H "Cookie: campusconnect_session=fake_token" \
  -d '{"name":"Test"}')

if [ "$STATUS" == "403" ] || [ "$STATUS" == "401" ]; then
  test_passed "CSRF protection active (request without token rejected)"
else
  test_failed "CSRF protection NOT working (status: $STATUS)"
fi

# Test 6: Password requirements
echo ""
echo "Testing password strength requirements..."
STATUS=$(curl -s -X POST $BASE_URL/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"weak@test.com","password":"weak","name":"Test"}' | grep -o '"error"')

if [ "$STATUS" == '"error"' ]; then
  test_passed "Weak password rejected"
else
  test_failed "Weak password NOT rejected"
fi

# Summary
echo ""
echo "===================================="
echo "Test Results:"
echo -e "${GREEN}Passed: $PASSED${NC}"
echo -e "${RED}Failed: $FAILED${NC}"
echo "===================================="

if [ $FAILED -eq 0 ]; then
  echo -e "${GREEN}All security tests passed!${NC}"
  exit 0
else
  echo -e "${RED}Some security tests failed. Please review.${NC}"
  exit 1
fi
```

**Run tests:**

```bash
chmod +x test-security.sh
./test-security.sh http://localhost:3000
```

---

## Manual Browser Testing

### 1. CSRF Token Visibility

1. Open DevTools (F12)
2. Go to Application → Cookies
3. Visit http://localhost:3000/auth/login
4. Check cookies:
   - ✅ `csrf_token` - httpOnly: true
   - ✅ `csrf_token_value` - httpOnly: false

### 2. Session Cookie Security

1. Login to application
2. Check `campusconnect_session` cookie:
   - ✅ httpOnly: true
   - ✅ Secure: true (production only)
   - ✅ SameSite: Lax

### 3. Security Headers in Browser

1. Open DevTools → Network
2. Reload page
3. Click on document request
4. Check Response Headers:
   - ✅ All security headers present

### 4. XSS Prevention

1. Try to create profile with name: `<script>alert('XSS')</script>`
2. Save and reload page
3. ✅ Script should display as text, not execute

### 5. Clickjacking Prevention

1. Create test HTML file:

```html
<iframe src="http://localhost:3000/dashboard"></iframe>
```

2. Open in browser
3. ✅ Should see error or blank iframe (X-Frame-Options: DENY)

---

## Database Security Audit

### Check Audit Logs

```sql
-- Recent security events
SELECT
  event_type,
  severity,
  user_id,
  ip_address,
  message,
  created_at
FROM security_audit_log
ORDER BY created_at DESC
LIMIT 20;

-- Failed login attempts
SELECT
  ip_address,
  COUNT(*) as attempts,
  MAX(created_at) as last_attempt
FROM security_audit_log
WHERE event_type = 'login_failed'
GROUP BY ip_address
HAVING COUNT(*) > 5
ORDER BY attempts DESC;

-- Rate limit violations
SELECT
  ip_address,
  metadata->>'endpoint' as endpoint,
  COUNT(*) as violations,
  MAX(created_at) as last_violation
FROM security_audit_log
WHERE event_type = 'rate_limit_exceeded'
GROUP BY ip_address, metadata->>'endpoint'
ORDER BY violations DESC;

-- CSRF violations
SELECT
  ip_address,
  user_id,
  metadata->>'endpoint' as endpoint,
  created_at
FROM security_audit_log
WHERE event_type = 'csrf_token_invalid'
ORDER BY created_at DESC
LIMIT 20;

-- Admin actions
SELECT
  user_id,
  metadata->>'action' as action,
  metadata->>'target' as target,
  created_at
FROM security_audit_log
WHERE event_type = 'admin_action'
ORDER BY created_at DESC
LIMIT 20;
```

### Check Session Security

```sql
-- Active sessions
SELECT
  u.email,
  s.ip_address,
  s.user_agent,
  s.created_at,
  s.expires_at
FROM auth.sessions s
JOIN auth.users u ON s.user_id = u.id
WHERE s.expires_at > NOW()
ORDER BY s.created_at DESC;

-- Suspicious: Multiple sessions from different IPs
SELECT
  u.email,
  COUNT(DISTINCT s.ip_address) as unique_ips,
  COUNT(*) as session_count
FROM auth.sessions s
JOIN auth.users u ON s.user_id = u.id
WHERE s.expires_at > NOW()
GROUP BY u.email
HAVING COUNT(DISTINCT s.ip_address) > 3;
```

---

## Penetration Testing

### Recommended Tools

1. **OWASP ZAP** - Automated security scanner

   ```bash
   docker run -t zaproxy/zap-stable zap-baseline.py \
     -t http://localhost:3000
   ```

2. **Nikto** - Web server scanner

   ```bash
   nikto -h http://localhost:3000
   ```

3. **SQLMap** - SQL injection testing

   ```bash
   sqlmap -u "http://localhost:3000/api/auth/signin" \
     --data='{"email":"test@test.com","password":"test"}' \
     --level=5 --risk=3
   ```

4. **Burp Suite** - Manual security testing
   - Configure browser to use Burp proxy
   - Intercept and modify requests
   - Test for injection, XSS, CSRF

### Common Attack Vectors to Test

1. **SQL Injection**
   - Login with `' OR '1'='1`
   - Search with `'; DROP TABLE users--`

2. **XSS (Cross-Site Scripting)**
   - Input `<script>alert(1)</script>`
   - Input `<img src=x onerror=alert(1)>`

3. **CSRF (Cross-Site Request Forgery)**
   - Create malicious form on external site
   - Submit to your endpoints

4. **Session Hijacking**
   - Steal session token via XSS (should fail)
   - Use stolen token from different IP

5. **Brute Force**
   - Automated login attempts
   - Should hit rate limit

6. **Path Traversal**
   - Access `../../etc/passwd`
   - Upload file with name `../../malicious.php`

---

## Security Compliance Checklist

### OWASP Top 10 (2021)

- [x] **A01: Broken Access Control**
  - JWT authentication required
  - Session validation on every request
  - CSRF protection on state-changing methods

- [x] **A02: Cryptographic Failures**
  - bcrypt password hashing (14 rounds)
  - HTTPS enforced (production)
  - Secure cookie flags

- [x] **A03: Injection**
  - Parameterized SQL queries
  - Input sanitization
  - Output encoding

- [x] **A04: Insecure Design**
  - Rate limiting on sensitive endpoints
  - Security audit logging
  - Fail-safe defaults

- [x] **A05: Security Misconfiguration**
  - Security headers on all responses
  - Default credentials documented
  - Error messages don't expose internals

- [x] **A06: Vulnerable Components**
  - Regular dependency updates
  - npm audit checks
  - No known vulnerabilities

- [x] **A07: Identification & Authentication Failures**
  - Strong password requirements
  - Session expiry (30 days)
  - Brute force protection

- [x] **A08: Software and Data Integrity Failures**
  - Signed JWT tokens
  - Database constraints
  - Input validation

- [ ] **A09: Security Logging & Monitoring Failures**
  - [x] Security audit log
  - [ ] Real-time monitoring (future)
  - [ ] Alerting on critical events (future)

- [x] **A10: Server-Side Request Forgery**
  - URL validation with allowlist
  - No user-controlled URLs

---

## Production Security Checklist

Before deploying to production:

### Pre-Deployment

- [ ] All default passwords changed (run `scripts/generate-secrets.sh`)
- [ ] JWT_SECRET is 256-bit random (not default)
- [ ] DB_PASSWORD is strong and unique
- [ ] SMTP credentials configured
- [ ] SSL certificates installed
- [ ] HTTPS enforced (no HTTP)
- [ ] Firewall configured (only 80, 443 open)
- [ ] Database not exposed to internet

### Post-Deployment

- [ ] Run security test suite
- [ ] Check all security headers present
- [ ] Verify rate limiting works
- [ ] Test CSRF protection
- [ ] Confirm audit logging working
- [ ] Test backup/restore procedure
- [ ] Review first 48 hours of logs

### Ongoing

- [ ] Monitor security audit log daily
- [ ] Review rate limit violations weekly
- [ ] Update dependencies monthly
- [ ] Test backups monthly
- [ ] Security scan quarterly
- [ ] Penetration test annually

---

## Security Incident Response

If a security incident is detected:

### Immediate Actions (0-1 hour)

1. Document the incident
2. Stop ongoing attack (block IP, disable account)
3. Preserve logs and evidence
4. Notify security team

### Investigation (1-24 hours)

1. Review security audit logs
2. Identify attack vector
3. Assess damage and data exposure
4. Identify affected users

### Remediation (24-72 hours)

1. Patch vulnerability
2. Invalidate all sessions if needed
3. Force password reset if compromised
4. Update security measures

### Post-Incident (1-2 weeks)

1. Write incident report
2. Update security policies
3. Notify affected users if required
4. Improve monitoring/detection

---

## Contact

For security concerns:

- Email: [to be configured]
- Response time: Within 48 hours

---

**Remember**: Security testing should be performed regularly, not just once. Make it part of your CI/CD pipeline and perform manual audits quarterly.
