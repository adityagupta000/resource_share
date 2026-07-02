# CampusConnect Security Implementation

## Enterprise-Grade Security - No Compromise

This document outlines the comprehensive security measures implemented in CampusConnect to ensure it meets enterprise standards for deployment in educational institutions.

---

## Table of Contents

1. [Authentication & Session Management](#authentication--session-management)
2. [CSRF Protection](#csrf-protection)
3. [Rate Limiting](#rate-limiting)
4. [Security Headers](#security-headers)
5. [Input Sanitization](#input-sanitization)
6. [Security Audit Logging](#security-audit-logging)
7. [Database Security](#database-security)
8. [API Security](#api-security)
9. [SSL/TLS Configuration](#ssltls-configuration)
10. [Security Best Practices](#security-best-practices)

---

## Authentication & Session Management

### Password Security
- **Hashing Algorithm**: bcrypt with 14 rounds (industry standard)
- **Password Requirements**:
  - Minimum 8 characters
  - At least one uppercase letter
  - At least one number
  - At least one special character

### JWT Tokens
- **Algorithm**: HS256 (HMAC with SHA-256)
- **Expiry**: 30 days (sliding window)
- **Secret**: 256-bit cryptographically secure random key
- **Storage**: httpOnly cookies (not accessible to JavaScript)

### Session Security
```typescript
{
  httpOnly: true,      // Prevents XSS theft
  secure: true,        // HTTPS only in production
  sameSite: 'lax',     // CSRF protection
  path: '/',
  maxAge: 30 days
}
```

### Session Tracking
Each session records:
- User ID
- IP address (for anomaly detection)
- User agent (device fingerprinting)
- Creation time
- Last access time

### Implementation Files
- `lib/auth/self-hosted.ts` - Core authentication logic
- `lib/auth/jwt-only.ts` - Edge runtime JWT validation
- `lib/auth/middleware.ts` - Session cookie management
- `middleware.ts` - Route protection

---

## CSRF Protection

### Double Submit Cookie Pattern

1. **Token Generation**:
   - Cryptographically secure 256-bit random token
   - Generated on every authenticated request
   - 24-hour expiry

2. **Token Storage**:
   - `csrf_token` (httpOnly) - Server validates this
   - `csrf_token_value` (readable) - Client sends this in header

3. **Validation**:
   - Client reads `csrf_token_value` from cookie
   - Client sends token in `x-csrf-token` header
   - Server compares header token with `csrf_token` cookie
   - Uses timing-safe comparison to prevent timing attacks

### Protected Methods
- POST
- PUT
- DELETE
- PATCH

GET/HEAD/OPTIONS requests don't require CSRF tokens.

### Implementation Files
- `lib/security/csrf-tokens.ts` - Token generation and validation
- `lib/security/csrf-middleware.ts` - API route wrapper
- `lib/csrf.ts` - Client-side utility
- `middleware.ts` - Token injection on every response

### Usage in API Routes

**Protected Endpoints:**
- `/api/auth/signin` - Login
- `/api/auth/signup` - Registration  
- `/api/auth/logout` - Logout
- `/api/auth/reset-password/confirm` - Password reset
- `/api/resources/[id]/ratings` - POST/PATCH rating submissions
- `/api/resources/[id]/download` - Resource downloads
- `/api/lost-items/messages` - POST message submissions
- `/api/lost-items` - POST/PUT/DELETE item operations
- `/api/claims` - POST/PUT claim operations
- `/api/assignments` - All write operations
- `/api/admin/*` - All admin endpoints

### Client-Side Integration

**Using fetchWithCSRF utility:**

```typescript
import { fetchWithCSRF } from '@/lib/csrf';

// Automatic CSRF token inclusion
const response = await fetchWithCSRF('/api/resources/:id/ratings', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ rating: 5, comment: 'Great resource!' })
});
```

**Features:**
- Reads token from `csrf_token_value` cookie
- Automatically adds `x-csrf-token` header
- Works with all HTTP methods
- Toast notifications on CSRF failures

### Recent CSRF Protection Additions

**July 2026 Updates:**
- Added CSRF protection to resource ratings API
- Fixed Lost & Found message submissions with CSRF
- Enhanced claim form submissions with CSRF
- All admin operations now CSRF-protected
- Assignment management fully protected
```typescript
import { withCSRFProtection } from '@/lib/security/csrf-middleware';

async function handleRequest(request: NextRequest) {
  // Your handler logic
}

export const POST = withCSRFProtection(handleRequest);
```

---

## Rate Limiting

### Rate Limit Configurations

| Endpoint Type | Window | Max Requests | Purpose |
|--------------|--------|--------------|---------|
| Login | 15 minutes | 5 | Prevent brute force |
| Signup | 1 hour | 3 | Prevent spam accounts |
| Password Reset | 1 hour | 3 | Prevent enumeration |
| Email Verification | 15 minutes | 5 | Prevent abuse |
| API Mutations | 1 minute | 30 | Prevent DoS |
| API Queries | 1 minute | 100 | Prevent scraping |
| File Uploads | 1 hour | 50 | Prevent storage abuse |

### Rate Limit Response Headers
```http
X-RateLimit-Limit: 5
X-RateLimit-Remaining: 2
X-RateLimit-Reset: 1641024000000
Retry-After: 300
```

### Implementation
- In-memory store (production should use Redis)
- Identified by: IP + User-Agent
- Automatic cleanup of expired entries
- Graceful degradation (doesn't break app if rate limiter fails)

### Implementation Files
- `lib/security/rate-limit.ts` - Rate limiting engine
- Applied in auth endpoints via `withRateLimit()` wrapper

---

## Security Headers

### Implemented Headers

#### Content-Security-Policy (CSP)
```
default-src 'self';
script-src 'self' 'unsafe-inline' 'unsafe-eval';
style-src 'self' 'unsafe-inline';
img-src 'self' data: https: blob:;
font-src 'self' data:;
connect-src 'self';
frame-ancestors 'none';
base-uri 'self';
form-action 'self';
upgrade-insecure-requests;
```

#### Strict-Transport-Security (HSTS)
```
max-age=31536000; includeSubDomains; preload
```
Forces HTTPS for 1 year.

#### X-Frame-Options
```
DENY
```
Prevents clickjacking attacks.

#### X-Content-Type-Options
```
nosniff
```
Prevents MIME type sniffing.

#### X-XSS-Protection
```
1; mode=block
```
Legacy XSS protection for older browsers.

#### Referrer-Policy
```
strict-origin-when-cross-origin
```
Controls referrer information leakage.

#### Permissions-Policy
```
camera=(), microphone=(), geolocation=(), payment=()
```
Restricts browser features.

### Implementation Files
- `lib/security/headers.ts` - Header generation
- `middleware.ts` - Applied on all responses

---

## Input Sanitization

### Sanitization Functions

#### HTML Sanitization
Prevents XSS by escaping:
- `<` → `&lt;`
- `>` → `&gt;`
- `&` → `&amp;`
- `"` → `&quot;`
- `'` → `&#x27;`
- `/` → `&#x2F;`

#### SQL Sanitization
Removes dangerous patterns:
- `;` (statement terminator)
- `--` (comment)
- `/* */` (block comment)
- `xp_`, `sp_` (system procedures)
- `EXEC`, `DROP`, `TRUNCATE`, `ALTER`

**Note**: Always use parameterized queries. This is defense-in-depth only.

#### Filename Sanitization
- Allows only: alphanumeric, dot, underscore, hyphen
- Prevents directory traversal (`..`)
- Removes leading dots
- Limits to 255 characters

#### URL Sanitization
- Validates URL format
- Allows only http/https protocols
- Optional domain whitelist
- Returns null for invalid URLs

#### Object Key Sanitization
Prevents prototype pollution by blocking:
- `__proto__`
- `constructor`
- `prototype`

### Implementation Files
- `lib/security/sanitize.ts` - All sanitization utilities
- Applied in signup, profile updates, content creation

---

## Security Audit Logging

### Logged Events

**Authentication Events**:
- Login success/failure
- Signup
- Email confirmation
- Password reset
- Logout

**Security Violations**:
- Rate limit exceeded
- CSRF token invalid
- Invalid session
- Brute force detected

**Authorization Events**:
- Unauthorized access attempts
- Permission denied

**Account Changes**:
- Profile updated
- Password changed
- Email changed

**Admin Actions**:
- All administrative operations
- Configuration changes

### Log Storage
- Database table: `security_audit_log`
- Retention: 90 days (automatic cleanup)
- Indexed by: event_type, severity, user_id, created_at, ip_address

### Log Format
```sql
{
  id: UUID,
  event_type: TEXT,
  severity: 'low' | 'medium' | 'high' | 'critical',
  user_id: UUID,
  ip_address: TEXT,
  user_agent: TEXT,
  metadata: JSONB,
  message: TEXT,
  created_at: TIMESTAMP
}
```

### Implementation Files
- `lib/security/audit-log.ts` - Logging utilities
- `database/init/07_security_tables.sql` - Database schema

### Usage
```typescript
import { SecurityLog } from '@/lib/security/audit-log';

// Log login success
await SecurityLog.loginSuccess(userId, ipAddress, userAgent);

// Log rate limit exceeded
await SecurityLog.rateLimitExceeded('/api/auth/signin', ipAddress);

// Log CSRF violation
await SecurityLog.csrfInvalid('/api/profile', userId, ipAddress);
```

---

## Database Security

### Connection Security
- Connection pooling (max 20 connections)
- Connection timeout: 2 seconds
- Idle timeout: 30 seconds
- Credentials via environment variables (never hardcoded)

### Query Security
- **Parameterized queries only** - prevents SQL injection
- Input validation before queries
- Error messages don't expose schema details

### Row-Level Security (RLS)
- Implemented in PostgreSQL
- Users can only access their own data
- Admin role bypasses RLS

### Database User Permissions
- Application user has limited permissions (no DROP, TRUNCATE)
- Separate admin user for migrations
- Read-only user for backups

### Backup Security
- Automated daily backups
- 30-day retention
- Encrypted at rest
- Stored outside application container

### Implementation Files
- `lib/database/client.ts` - Connection pooling
- `database/init/*.sql` - Schema with RLS policies

---

## API Security

### Authentication Required
All API endpoints require valid JWT except:
- `/api/auth/signin`
- `/api/auth/signup`
- `/api/auth/confirm`
- `/api/health`

### Request Validation
1. JWT validation (signature and expiry)
2. CSRF token validation (state-changing methods)
3. Rate limit check
4. Input schema validation (Zod)
5. Input sanitization

### Error Handling
- Never expose stack traces in production
- Generic error messages to prevent information leakage
- Detailed errors logged server-side only

### Response Headers
- No caching for authenticated responses
- `Cache-Control: no-store, no-cache, must-revalidate`
- Security headers on all responses

---

## SSL/TLS Configuration

### Requirements (Production)
- TLS 1.2 minimum (TLS 1.3 recommended)
- Strong cipher suites only
- Perfect Forward Secrecy (PFS)
- Certificate from trusted CA (Let's Encrypt recommended)

### Nginx Configuration
```nginx
ssl_protocols TLSv1.2 TLSv1.3;
ssl_ciphers HIGH:!aNULL:!MD5;
ssl_prefer_server_ciphers on;
ssl_session_cache shared:SSL:10m;
ssl_session_timeout 10m;
```

### Certificate Management
- Automatic renewal via Certbot
- OCSP stapling enabled
- HSTS preload recommended

### Implementation Files
- `nginx/nginx.conf` - SSL configuration
- `scripts/setup-ssl.sh` - Certificate setup
- `docker-compose.yml` - Nginx and Certbot services

---

## Security Best Practices

### For Developers

1. **Never Trust User Input**
   - Validate all inputs
   - Sanitize before storage
   - Escape before display

2. **Use Parameterized Queries**
   ```typescript
   // ✅ GOOD
   await query('SELECT * FROM users WHERE id = $1', [userId]);
   
   // ❌ BAD
   await query(`SELECT * FROM users WHERE id = '${userId}'`);
   ```

3. **Protect Sensitive Data**
   - Never log passwords or tokens
   - Redact sensitive data in logs
   - Use environment variables for secrets

4. **Keep Dependencies Updated**
   ```bash
   npm audit
   npm audit fix
   ```

5. **Use Security Wrappers**
   ```typescript
   // Rate limiting
   export const POST = withRateLimit(RATE_LIMITS.LOGIN, handleLogin);
   
   // CSRF protection
   export const POST = withCSRFProtection(handleUpdate);
   ```

### For Administrators

1. **Change Default Credentials**
   - Run `scripts/generate-secrets.sh`
   - Update `.env` file
   - Never commit `.env` to version control

2. **Enable HTTPS**
   - Use Let's Encrypt for free certificates
   - Enforce HTTPS redirect
   - Enable HSTS

3. **Monitor Logs**
   - Review `security_audit_log` daily
   - Set up alerts for critical events
   - Monitor rate limit violations

4. **Regular Backups**
   - Verify automated backups running
   - Test restore procedure quarterly
   - Store backups securely off-site

5. **Keep System Updated**
   ```bash
   docker-compose pull
   docker-compose up -d --build
   ```

### For College IT Teams

1. **Network Security**
   - Firewall allows only ports 80, 443
   - Block direct access to port 5432 (PostgreSQL)
   - Use internal network for database

2. **Access Control**
   - Limit admin access to authorized personnel
   - Use strong passwords for admin accounts
   - Enable MFA for admin accounts (future feature)

3. **Compliance**
   - Review audit logs for compliance requirements
   - Export logs for long-term storage
   - Follow FERPA/GDPR requirements for student data

4. **Incident Response**
   - Document security incidents
   - Review logs for compromise indicators
   - Have rollback plan ready

---

## Security Checklist

### Pre-Deployment
- [ ] All default passwords changed
- [ ] JWT_SECRET is 256-bit random key
- [ ] SSL certificates installed
- [ ] Firewall configured
- [ ] Backup system tested
- [ ] Security headers verified
- [ ] Rate limiting tested
- [ ] CSRF protection tested

### Post-Deployment
- [ ] Monitor logs for first 48 hours
- [ ] Test authentication flow
- [ ] Verify HTTPS enforced
- [ ] Check backup creation
- [ ] Review security audit log
- [ ] Test rate limiting on login
- [ ] Verify admin panel access restricted

### Monthly Maintenance
- [ ] Review security audit logs
- [ ] Check for dependency updates
- [ ] Verify backups are working
- [ ] Test restore procedure
- [ ] Review user accounts for anomalies
- [ ] Check disk space
- [ ] Review rate limit violations

---

## Security Contact

If you discover a security vulnerability:

1. **Do NOT** open a public issue
2. Email: [security contact - to be configured]
3. Include:
   - Description of vulnerability
   - Steps to reproduce
   - Potential impact
   - Suggested fix (if any)

We take security seriously and will respond within 48 hours.

---

## Compliance

CampusConnect implements security controls to help colleges meet:
- **FERPA** (Family Educational Rights and Privacy Act)
- **GDPR** (General Data Protection Regulation)
- **OWASP Top 10** security risks mitigation
- **PCI DSS** compliance (if handling payments)

**Note**: Compliance is a shared responsibility. Colleges must also implement organizational controls and policies.

---

## Security Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                         Internet                             │
└────────────────────┬────────────────────────────────────────┘
                     │
                     │ HTTPS (443)
                     │
┌────────────────────▼────────────────────────────────────────┐
│                    Nginx (Reverse Proxy)                     │
│  - SSL/TLS Termination                                       │
│  - Rate Limiting (IP-based)                                  │
│  - Security Headers                                          │
│  - Request Filtering                                         │
└────────────────────┬────────────────────────────────────────┘
                     │
                     │ HTTP (3000)
                     │
┌────────────────────▼────────────────────────────────────────┐
│               Next.js Middleware                             │
│  - JWT Validation                                            │
│  - CSRF Token Generation                                     │
│  - Security Headers                                          │
│  - Route Protection                                          │
└────────────────────┬────────────────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────────────────┐
│                  API Routes                                  │
│  - Rate Limiting (per endpoint)                              │
│  - CSRF Validation                                           │
│  - Input Validation (Zod)                                    │
│  - Input Sanitization                                        │
│  - Security Audit Logging                                    │
└───────────┬────────────────────┬────────────────────────────┘
            │                    │
            │                    │
┌───────────▼──────────┐ ┌──────▼─────────────────────────────┐
│  PostgreSQL          │ │  Security Audit Log                 │
│  - Parameterized     │ │  - All auth events                  │
│  - RLS Policies      │ │  - Security violations              │
│  - Connection Pool   │ │  - Admin actions                    │
│  - Encrypted Backups │ │  - 90-day retention                 │
└──────────────────────┘ └────────────────────────────────────┘
```

---

## Version History

- **v1.0.0** (2026-07-01) - Initial enterprise security implementation
  - bcrypt password hashing (14 rounds)
  - JWT authentication with httpOnly cookies
  - CSRF protection (Double Submit Cookie)
  - Rate limiting on all auth endpoints
  - Security headers (CSP, HSTS, X-Frame-Options, etc.)
  - Input sanitization
  - Security audit logging
  - Database connection pooling with parameterized queries

---

## Future Security Enhancements

Planned for future releases:
- [ ] Multi-Factor Authentication (MFA)
- [ ] WebAuthn/FIDO2 support
- [ ] IP allowlist/blocklist
- [ ] Geo-blocking
- [ ] Advanced bot detection
- [ ] Account lockout after failed attempts
- [ ] Security token for API integrations
- [ ] Role-based access control (RBAC)
- [ ] Data encryption at rest
- [ ] Security scanning in CI/CD
- [ ] Penetration testing results

---

**Remember**: Security is not a feature, it's a continuous process. Stay vigilant, keep systems updated, and monitor logs regularly.
