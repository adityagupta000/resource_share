# Supabase → Self-Hosted Migration Status

**Migration Start Date:** July 1, 2026  
**Target Completion:** July 15, 2026  
**Current Status:** 85% Complete (Infrastructure Done, Documentation Pending)

---

## Migration Overview

**Goal:** Transform CampusConnect from a Supabase-dependent SaaS to a fully self-hosted, on-premises college management system that can be sold as a one-time license.

**Rationale:**
- Data sovereignty for educational institutions
- Eliminate recurring SaaS costs ($300-7K/year per college)
- Enable offline operation (no internet dependency)
- Full control over data and infrastructure

---

## Phase 1: Database Migration ✅ COMPLETE

### Tasks Completed

- [x] **PostgreSQL 17 Setup** (July 1, 2026)
  - Docker image: `postgres:17-alpine`
  - Connection pooling: pg library with 20 max connections
  - File: `lib/database/client.ts` (337 lines)
  - Health checks configured

- [x] **Database Initialization Scripts** (July 1, 2026)
  - `01_create_extensions.sql` - PostgreSQL extensions
  - `02_create_auth_schema.sql` - Self-hosted auth tables
  - `03_initial_schema.sql` - Application schema
  - `04_lost_and_found.sql` - Lost & found tables
  - `05_seed_admin.sql` - Default admin user
  - `06_cron_jobs.sql` - Scheduled tasks
  - `07_security_tables.sql` - Security/audit tables

- [x] **Connection Pooling**
  - Max connections: 20
  - Idle timeout: 30 seconds
  - Connection timeout: 5 seconds
  - SSL support: Configurable

- [x] **Query Interface**
  - Parameterized queries (SQL injection prevention)
  - Transaction support with rollback
  - Slow query logging (>1 second)
  - Error logging with context

### Replaced Components

| Component              | Before (Supabase)       | After (Self-Hosted)    | Status |
| ---------------------- | ----------------------- | ---------------------- | ------ |
| Database               | Supabase PostgreSQL 15  | PostgreSQL 17 Alpine   | ✅     |
| Connection Management  | Supabase client         | pg Pool                | ✅     |
| Query Builder          | supabase.from()         | pg parameterized query | ✅     |
| Database Migrations    | Supabase Dashboard      | SQL init scripts       | ✅     |

---

## Phase 2: Authentication Migration ✅ COMPLETE

### Tasks Completed

- [x] **Self-Hosted Auth System** (July 1, 2026)
  - File: `lib/auth/self-hosted.ts` (600+ lines)
  - Password hashing: bcrypt with 14 rounds
  - JWT generation: jose library (HS256)
  - Token expiry: 30 days (configurable)

- [x] **Session Management** (July 1, 2026)
  - File: `lib/auth/middleware.ts` (200+ lines)
  - Session tracking: IP address + user agent
  - Session expiry: 30 days
  - Session table: `auth.sessions`

- [x] **Email Confirmation** (July 1, 2026)
  - Token-based confirmation
  - 64-character random tokens
  - Token stored in `auth.users.confirmation_token`
  - Expires after confirmation

- [x] **Password Reset Flow** (July 1, 2026)
  - Secure token generation (64 chars)
  - 1-hour expiry
  - Email-based reset
  - Token invalidation after use

- [x] **Auth Helper Functions**
  - Server-side: `lib/auth/server.ts`
  - Client-side: `lib/auth/client.ts`
  - Password validation: `lib/auth/password-validation.ts`
  - JWT utilities: `lib/auth/jwt-only.ts`

### Replaced Components

| Component           | Before (Supabase)        | After (Self-Hosted)        | Status |
| ------------------- | ------------------------ | -------------------------- | ------ |
| Password Hashing    | Supabase Auth (bcrypt)   | bcrypt 14 rounds           | ✅     |
| JWT Generation      | Supabase Auth            | jose library (HS256)       | ✅     |
| Session Storage     | Supabase auth.sessions   | PostgreSQL auth.sessions   | ✅     |
| Email Confirmation  | Supabase magic links     | SMTP with token            | ✅     |
| Password Reset      | Supabase reset flow      | Custom token-based flow    | ✅     |
| Auth Cookies        | Supabase cookies         | Custom httpOnly cookies    | ✅     |

### API Endpoints Created

```
POST   /api/auth/signup              ✅ User registration
POST   /api/auth/signin              ✅ User login
GET    /api/auth/confirm             ✅ Email confirmation
POST   /api/auth/signout             ✅ Sign out
GET    /api/auth/session             ✅ Session validation
POST   /api/auth/reset-password      ✅ Password reset request
POST   /api/auth/reset-password/confirm  ✅ Password reset confirm
POST   /api/auth/check-email         ✅ Email availability
POST   /api/auth/check-usn           ✅ USN availability
GET    /api/auth/rate-limit          ✅ Rate limit info
GET    /api/auth/storage             ✅ Storage info
```

---

## Phase 3: Email Service Migration ✅ COMPLETE

### Tasks Completed

- [x] **SMTP Email Service** (July 1, 2026)
  - File: `lib/email/service.ts` (486 lines)
  - Provider: Nodemailer
  - HTML email templates
  - SMTP configuration via environment variables

- [x] **Email Templates**
  - Email confirmation email (HTML)
  - Password reset email (HTML)
  - Welcome email (HTML)
  - Assignment reminder email (mentioned in docs)

- [x] **SMTP Configuration**
  - Support for Gmail, Office 365, SendGrid
  - Support for any SMTP server
  - TLS/SSL support
  - Authentication with username/password

### Replaced Components

| Component        | Before (Supabase)     | After (Self-Hosted)        | Status |
| ---------------- | --------------------- | -------------------------- | ------ |
| Email Service    | Supabase Auth Emails  | Nodemailer + SMTP          | ✅     |
| Email Templates  | Supabase default      | Custom HTML templates      | ✅     |
| Email Provider   | Supabase SMTP         | Configurable SMTP server   | ✅     |

---

## Phase 4: Backup & Operations ✅ COMPLETE

### Tasks Completed

- [x] **Automated Backup Service** (July 1, 2026)
  - File: `scripts/backup-service.js` (5.3KB)
  - Schedule: Daily at 3 AM UTC (configurable)
  - Retention: 30 days (configurable)
  - Format: Compressed SQL dumps (gzip)
  - Tool: PostgreSQL pg_dump

- [x] **Manual Backup Script** (July 1, 2026)
  - File: `scripts/manual-backup.sh` (1.6KB)
  - On-demand backup trigger
  - Same format as automated backups

- [x] **Restore Script** (July 1, 2026)
  - File: `scripts/restore-backup.sh` (3KB)
  - Safety backup before restore
  - Automatic gunzip for compressed backups
  - Validation of backup file

- [x] **Secrets Generator** (July 1, 2026)
  - File: `scripts/generate-secrets.sh` (2.3KB)
  - Generates JWT_SECRET (64 chars)
  - Generates DB_PASSWORD (32 chars)
  - Generates ADMIN_PASSWORD (24 chars)
  - Generates CRON_SECRET (32 chars)

- [x] **Cron Service** (July 1, 2026)
  - File: `scripts/cron-service.js` (2.4KB)
  - Lost & found item expiry (7 days)
  - Claimed item cleanup (24 hours)
  - Runs daily

### Replaced Components

| Component            | Before (Supabase)         | After (Self-Hosted)        | Status |
| -------------------- | ------------------------- | -------------------------- | ------ |
| Automated Backups    | Supabase automated backup | pg_dump with cron          | ✅     |
| Point-in-time Restore| Supabase PITR             | Manual restore from dumps  | ✅     |
| Database Monitoring  | Supabase Dashboard        | Docker health checks       | ✅     |

---

## Phase 5: Docker Orchestration ✅ COMPLETE

### Tasks Completed

- [x] **Docker Compose Setup** (July 1, 2026)
  - 4 services: postgres, app, cron, backup
  - Named volumes for persistence
  - Health checks for all services
  - Resource limits configured
  - Logging with rotation

- [x] **Multi-Stage Dockerfile** (July 1, 2026)
  - 5 stages: deps, builder, runner, cron, backup
  - Optimized image size (150-200MB)
  - Non-root user (security)
  - tini init system (proper signal handling)

- [x] **Network Configuration**
  - Bridge network: `campusconnect_network`
  - Service discovery via DNS
  - Internal communication only

- [x] **Volume Management**
  - `postgres_data` - Database persistence
  - `uploads_data` - File uploads
  - `certbot_data` - SSL certificates (future)
  - `./database/backups` - Backup storage (host mount)

### Docker Services

```yaml
postgres:           # PostgreSQL 17 Alpine
  resources:        # 1 CPU, 1GB RAM
  health:          # pg_isready check every 10s
  volumes:         # postgres_data, backups mount

campusconnect-app:  # Next.js 16 application
  resources:        # 2 CPU, 2GB RAM
  health:          # HTTP health check every 30s
  depends_on:      # postgres (healthy)

cron:               # Scheduled tasks
  script:          # cron-service.js
  depends_on:      # postgres (healthy)

backup:             # Automated backups
  script:          # backup-service.js
  schedule:        # Daily 3 AM UTC
  depends_on:      # postgres (healthy)
```

---

## Phase 6: Configuration & Environment ✅ COMPLETE

### Tasks Completed

- [x] **Environment Template** (July 1, 2026)
  - File: `.env.template` (71 lines)
  - Complete configuration documentation
  - Examples for Gmail, Office 365, SendGrid
  - Security warnings for production

- [x] **Environment Variables**
  - Application: NODE_ENV, APP_URL
  - Database: DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD
  - Authentication: JWT_SECRET, JWT_EXPIRY
  - Email: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS
  - Security: CRON_SECRET, EMAIL_CONFIRMATION_REQUIRED

- [x] **Configuration Validation**
  - Database connection validation
  - SMTP credentials validation
  - JWT secret validation

---

## Phase 7: Code Cleanup 🟡 IN PROGRESS

### Tasks Remaining

- [ ] **Remove Unused Supabase Code** (Est: 2-3 hours)
  - [ ] Delete `lib/supabase/` folder (if truly unused)
  - [ ] OR document dual-support strategy (if still used)
  - [ ] Remove Supabase imports from components
  - [ ] Update `package.json` to remove @supabase dependencies

- [ ] **Update Test Suite** (Est: 4-6 hours)
  - [ ] Replace Supabase mocks with PostgreSQL mocks
  - [ ] Update auth tests for self-hosted system
  - [ ] Verify all 454 tests pass
  - [ ] Update test fixtures

- [ ] **CSRF Protection Audit** (Est: 2-3 hours)
  - [ ] Verify CSRF tokens on all POST routes
  - [ ] Verify CSRF tokens on all PUT routes
  - [ ] Verify CSRF tokens on all DELETE routes
  - [ ] Add missing CSRF validation

- [ ] **Database Security Audit** (Est: 2-3 hours)
  - [ ] Verify RLS policies in SQL files
  - [ ] Add missing RLS policies
  - [ ] Test RLS enforcement
  - [ ] Document security policies

### Current Issues

**Supabase Code Still Present:**
```
lib/supabase/
├── client.ts     ⚠️ Shows deprecation warning
├── server.ts     ⚠️ Shows deprecation warning
├── middleware.ts ⚠️ Unknown if used
└── proxy.ts      ⚠️ Unknown if used
```

**Deprecation Warnings Found:**
```typescript
// lib/auth/client.ts
console.warn("⚠️ supabase.from('${table}') is deprecated. Use API routes instead.");

// lib/auth/server.ts
console.warn("⚠️ supabase.from('${table}') is deprecated. Use query() instead.");
```

**Action:** Determine if Supabase code is still used or can be removed entirely.

---

## Phase 8: Documentation Updates 🔴 CRITICAL

### Tasks Remaining

- [ ] **Update README.md** (Est: 2-3 hours) 🔴 HIGH PRIORITY
  - [ ] Remove "Supabase" from prerequisites
  - [ ] Change "Argon2id" to "bcrypt (14 rounds)"
  - [ ] Update Quick Start to remove Supabase setup
  - [ ] Update Tech Stack section
  - [ ] Remove Supabase from Acknowledgments
  - [ ] Add self-hosted PostgreSQL info

- [ ] **Update docs/PROJECT_OVERVIEW.md** (Est: 1 hour)
  - [ ] Remove Supabase references
  - [ ] Update architecture diagram
  - [ ] Document self-hosted infrastructure

- [ ] **Update docs/ARCHITECTURE.md** (Est: 1-2 hours)
  - [ ] Update data flow diagrams
  - [ ] Remove Supabase components
  - [ ] Add PostgreSQL connection pooling
  - [ ] Document self-hosted auth flow

- [ ] **Update docs/SECURITY_FEATURES.md** (Est: 30 min)
  - [ ] Fix password hashing (Argon2id → bcrypt)
  - [ ] Update authentication section
  - [ ] Document self-hosted security

- [ ] **Update docs/GETTING_STARTED.md** (Est: 1-2 hours)
  - [ ] Remove Supabase setup steps
  - [ ] Add PostgreSQL setup
  - [ ] Add SMTP configuration guide
  - [ ] Update environment setup

- [ ] **Update docs/API_DOCUMENTATION.md** (Est: 1 hour)
  - [ ] Remove Supabase auth references
  - [ ] Update auth flow documentation
  - [ ] Add self-hosted endpoints

- [ ] **Create Missing Documentation** (Est: 3-4 hours)
  - [ ] AUTH_MIGRATION_COMPLETE.md - Migration summary
  - [ ] MIGRATION_GUIDE.md - Step-by-step migration guide
  - [ ] PHASE2_AUTH_PROGRESS.md - Auth implementation details
  - [ ] IMPLEMENTATION_STATUS.md - Project progress tracking

### Documentation Inconsistencies

| Document                | Current State        | Needs Update To           | Priority |
| ----------------------- | -------------------- | ------------------------- | -------- |
| README.md               | Says "Supabase"      | Self-hosted PostgreSQL    | 🔴 HIGH  |
| README.md               | Says "Argon2id"      | bcrypt (14 rounds)        | 🔴 HIGH  |
| PROJECT_OVERVIEW.md     | Mixed messages       | Self-hosted only          | 🟡 MED   |
| ARCHITECTURE.md         | Shows Supabase       | PostgreSQL architecture   | 🟡 MED   |
| SECURITY_FEATURES.md    | Says Argon2id        | bcrypt                    | 🟡 MED   |
| GETTING_STARTED.md      | Supabase setup       | Self-hosted setup         | 🔴 HIGH  |
| API_DOCUMENTATION.md    | Supabase auth        | Self-hosted auth          | 🟢 LOW   |

---

## Phase 9: Security Hardening 🟡 PENDING

### Tasks Remaining

- [ ] **SSL/TLS Setup** (Est: 3-4 hours)
  - [ ] Let's Encrypt integration
  - [ ] Certificate auto-renewal
  - [ ] HTTPS redirect
  - [ ] Update docker-compose with nginx/traefik

- [ ] **Content Security Policy** (Est: 1-2 hours)
  - [ ] Configure CSP headers
  - [ ] Test CSP in production
  - [ ] Document CSP rules

- [ ] **Security Audit** (Est: 4-8 hours)
  - [ ] OWASP Top 10 checklist
  - [ ] SQL injection testing
  - [ ] XSS testing
  - [ ] CSRF testing
  - [ ] Authentication bypass testing
  - [ ] Authorization testing

- [ ] **Penetration Testing** (Est: 1-2 days)
  - [ ] External pentest (if budget allows)
  - [ ] OR internal security review
  - [ ] Vulnerability remediation

---

## Phase 10: Production Deployment 🟡 PENDING

### Tasks Remaining

- [ ] **Staging Environment** (Est: 2-3 hours)
  - [ ] Deploy to test server
  - [ ] Configure production-like settings
  - [ ] Test with real SMTP server
  - [ ] Test with SSL/TLS

- [ ] **Load Testing** (Est: 4-6 hours)
  - [ ] Test with 100 concurrent users
  - [ ] Test with 1000 concurrent users
  - [ ] Test with 5000 concurrent users
  - [ ] Identify bottlenecks
  - [ ] Optimize if needed

- [ ] **Monitoring Setup** (Est: 3-4 hours)
  - [ ] Set up Prometheus + Grafana (or similar)
  - [ ] Configure alerts (email/Slack)
  - [ ] Monitor health checks
  - [ ] Monitor backup success/failure
  - [ ] Monitor disk usage

- [ ] **Documentation for IT Teams** (Est: 2-3 hours)
  - [ ] Server requirements
  - [ ] Installation guide
  - [ ] Troubleshooting guide
  - [ ] Backup/restore procedures
  - [ ] Upgrade procedures

- [ ] **Pilot Deployment** (Est: 1-2 weeks)
  - [ ] Deploy to first college
  - [ ] Gather feedback
  - [ ] Fix bugs
  - [ ] Iterate

---

## Migration Timeline

```
Week 1 (July 1-7, 2026) ✅ COMPLETE
├── Day 1-2: Database migration (PostgreSQL setup, SQL scripts)
├── Day 3-4: Authentication migration (bcrypt, JWT, sessions)
├── Day 5: Email service (SMTP, nodemailer, templates)
└── Day 6-7: Docker orchestration (4 services, volumes, health checks)

Week 2 (July 8-14, 2026) 🔴 IN PROGRESS
├── Day 1-2: Code cleanup (remove Supabase, update tests)
├── Day 3-4: Documentation updates (README, guides)
└── Day 5-7: Security hardening (SSL, CSP, audit)

Week 3 (July 15-21, 2026) 🟡 PLANNED
├── Day 1-2: Staging deployment
├── Day 3-4: Load testing
└── Day 5-7: Monitoring setup

Week 4 (July 22-28, 2026) 🟡 PLANNED
└── Pilot deployment to first college
```

---

## Risk Assessment

### High Risk 🔴

1. **Documentation Inconsistency**
   - **Risk:** Potential customers/users confused by mixed messaging
   - **Impact:** Loss of credibility, support burden
   - **Mitigation:** Prioritize documentation update (Week 2)

2. **Untested with 1000+ Users**
   - **Risk:** Performance issues under load
   - **Impact:** System crashes, slow response times
   - **Mitigation:** Load testing before pilot (Week 3)

### Medium Risk 🟡

3. **Legacy Supabase Code**
   - **Risk:** Unclear if code is used or can be removed
   - **Impact:** Maintenance burden, confusion
   - **Mitigation:** Audit and remove/document (Week 2)

4. **SSL/TLS Not Configured**
   - **Risk:** Unencrypted traffic in production
   - **Impact:** Security vulnerability
   - **Mitigation:** Set up Let's Encrypt (Week 2)

### Low Risk 🟢

5. **Test Suite Outdated**
   - **Risk:** Tests may reference Supabase mocks
   - **Impact:** False positives/negatives
   - **Mitigation:** Update tests (Week 2)

---

## Success Criteria

### Infrastructure (Phase 1-6) ✅ COMPLETE

- [x] PostgreSQL 17 running in Docker
- [x] Self-hosted authentication with bcrypt + JWT
- [x] SMTP email service functional
- [x] Automated backups working (daily)
- [x] Docker Compose with 4 services
- [x] Environment configuration complete

### Code Quality (Phase 7) 🟡 IN PROGRESS

- [ ] No Supabase code in production build
- [ ] All 454 tests passing
- [ ] CSRF protection on all mutations
- [ ] RLS policies verified

### Documentation (Phase 8) 🔴 PENDING

- [ ] README.md accurately reflects self-hosted architecture
- [ ] All docs/*.md files consistent
- [ ] Installation guide accurate
- [ ] SMTP setup guide complete

### Security (Phase 9) 🟡 PENDING

- [ ] SSL/TLS enabled in production
- [ ] CSP headers configured
- [ ] Security audit complete
- [ ] No high-severity vulnerabilities

### Production (Phase 10) 🟡 PENDING

- [ ] Staging deployment successful
- [ ] Load testing passed (1000+ users)
- [ ] Monitoring and alerting active
- [ ] Pilot college deployment complete

---

## Lessons Learned

### What Went Well ✅

1. **Database Migration** - Smooth transition to PostgreSQL with pg library
2. **Authentication** - Self-hosted auth system works reliably with bcrypt
3. **Docker Setup** - Multi-stage builds optimized image size
4. **Backup System** - Automated backups work as expected

### What Could Be Improved ⚠️

1. **Documentation** - Should have updated docs alongside code migration
2. **Testing** - Test suite not updated during migration
3. **Code Cleanup** - Left legacy Supabase code in place
4. **Communication** - Mixed messaging about Supabase vs self-hosted

### Best Practices for Next Migration 📝

1. Update documentation immediately after code changes
2. Remove legacy code as soon as it's replaced
3. Update tests in parallel with implementation
4. Use feature flags for gradual rollout
5. Document decisions in migration log

---

## Support & Questions

**Migration Lead:** Development Team  
**Technical Questions:** Open GitHub issue or email support@campusconnect.edu  
**Documentation Issues:** Create PR or issue in docs/ folder

---

**Last Updated:** July 8, 2026  
**Next Review:** July 11, 2026 (after documentation updates)
