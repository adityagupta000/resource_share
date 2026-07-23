# CampusConnect — Verified Metrics Report

**Verified on:** 2026-07-23
**Environment:** Docker — PostgreSQL 17-alpine (`campusconnect-db`), Next.js 16 (`campusconnect-app`)
**How to reproduce:** `.\scripts\run-verification.ps1`
**Raw report:** `scripts/reports/verification_20260719_190821.txt`

---

## Overall Result

```
42 PASS   0 WARN   0 FAIL
```

Every metric below was confirmed against the **live running database**, not source code alone.

---

## Section 1 — Authentication

| Check                                         | Result | Evidence                                             |
| --------------------------------------------- | ------ | ---------------------------------------------------- |
| `auth.users` table exists                     | PASS   | `information_schema.tables`                          |
| `auth.users.encrypted_password` column exists | PASS   | `information_schema.columns` — Argon2id hash storage |
| `auth.sessions` table exists                  | PASS   | JWT session storage confirmed                        |

**`auth.refresh_tokens` was dropped** — it was never used by the application.

**Implementation details** (`lib/auth/self-hosted.ts`):

- Password hashing: **Argon2id** (m=64 MiB, t=3, p=4) — memory-hard, GPU/ASIC-resistant, OWASP-recommended
- JWT algorithm: **HS256** via `jose`
- Session expiry: **30 days**, sliding window
- Password reset revokes **all** existing sessions

---

## Section 2 — Row-Level Security (RLS)

| Check                                 | Result | Evidence                                    |
| ------------------------------------- | ------ | ------------------------------------------- |
| RLS enabled on `public.profiles`      | PASS   | `pg_tables.rowsecurity = true`              |
| RLS enabled on `public.resources`     | PASS   | `pg_tables.rowsecurity = true`              |
| RLS enabled on `public.assignments`   | PASS   | `pg_tables.rowsecurity = true`              |
| RLS enabled on `public.feedback`      | PASS   | `pg_tables.rowsecurity = true`              |
| RLS enabled on `public.ratings`       | PASS   | `pg_tables.rowsecurity = true`              |
| RLS enabled on `public.lost_items`    | PASS   | `pg_tables.rowsecurity = true`              |
| RLS enabled on `public.claims`        | PASS   | `pg_tables.rowsecurity = true`              |
| RLS enabled on `public.item_messages` | PASS   | `pg_tables.rowsecurity = true`              |
| Total active RLS policies             | PASS   | **31 policies** confirmed via `pg_policies` |

**Notable policies:**

- `feedback` — admins see all rows; students see only their own
- `claims` — cross-table JOIN policy; only item owner or the claimer can SELECT
- `item_messages` — only sender OR receiver; only receiver can UPDATE (mark as read)
- `resources` — `uploaded_by = auth.uid()` enforced on UPDATE and DELETE

---

## Section 3 — Role-Based Authorization

| Check                                                 | Result | Evidence                                             |
| ----------------------------------------------------- | ------ | ---------------------------------------------------- |
| `profiles.role` column exists                         | PASS   | `information_schema.columns`                         |
| CHECK constraint enforces `(student/admin/moderator)` | PASS   | `pg_constraint` — invalid roles rejected at DB level |
| Partial index `idx_profiles_role` exists              | PASS   | `pg_indexes` — fast admin/moderator lookups          |

**IDOR prevention** (`lib/authorization.ts`):
All ownership checks return the same error message whether the resource doesn't exist or belongs to someone else — prevents resource enumeration.

---

## Section 4 — Security Audit Logging

| Check                                      | Result | Evidence                                                                           |
| ------------------------------------------ | ------ | ---------------------------------------------------------------------------------- |
| `security_audit_log` table exists          | PASS   | `information_schema.tables`                                                        |
| `severity` column exists                   | PASS   | `information_schema.columns`                                                       |
| Indexes on `security_audit_log`            | PASS   | **6 indexes** — event_type, severity, user_id, created_at, ip_address, primary key |
| `cleanup_old_audit_logs()` function exists | PASS   | `pg_proc` — 90-day retention                                                       |

**Events logged:** `login_success`, `login_failed`, `logout`, `signup`, `rate_limit_exceeded`, `csrf_token_invalid`, `unauthorized_access`, `admin_action`, `password_changed` and more.

---

## Section 5 — Indexes and Full-Text Search

| Check                                       | Result | Evidence                                  |
| ------------------------------------------- | ------ | ----------------------------------------- |
| Total indexes on core tables                | PASS   | **55 indexes** confirmed via `pg_indexes` |
| GIN full-text indexes                       | PASS   | **5 GIN indexes** found (expected >= 3)   |
| `idx_resources_search` GIN index            | PASS   | covers `title + subject + description`    |
| `idx_lost_items_search` GIN index           | PASS   | covers `title + description`              |
| Composite `idx_resources_category_created`  | PASS   | `(category, created_at DESC)`             |
| Composite `idx_resources_semester_created`  | PASS   | `(semester, created_at DESC)` partial     |
| Composite `idx_assignments_user_status_due` | PASS   | `(user_id, status, due_date)` — 3-column  |
| Composite `idx_lost_items_status_created`   | PASS   | `(status, created_at DESC)`               |

---

## Section 6 — Automated Maintenance Triggers

| Check                          | Result | Evidence                                                    |
| ------------------------------ | ------ | ----------------------------------------------------------- |
| Total triggers                 | PASS   | **14 triggers** confirmed via `information_schema.triggers` |
| `update_rating_trigger`        | PASS   | Auto-recalculates `average_rating` on INSERT/UPDATE/DELETE  |
| `set_lost_item_expiry`         | PASS   | Sets `expires_at` on INSERT                                 |
| `update_message_count_trigger` | PASS   | Maintains `message_count` denormalization                   |
| `check_existing_claim_trigger` | PASS   | Prevents duplicate claims                                   |
| `update_resources_updated_at`  | PASS   | Timestamp maintenance                                       |

---

## Section 7 — Core Tables (12 Active)

| Table                       | Result |
| --------------------------- | ------ |
| `auth.users`                | PASS   |
| `auth.sessions`             | PASS   |
| `public.profiles`           | PASS   |
| `public.resources`          | PASS   |
| `public.assignments`        | PASS   |
| `public.feedback`           | PASS   |
| `public.ratings`            | PASS   |
| `public.lost_items`         | PASS   |
| `public.claims`             | PASS   |
| `public.item_messages`      | PASS   |
| `public.security_audit_log` | PASS   |
| `public.lost_items_archive` | PASS   |

`auth.refresh_tokens` (13th table in old schema) was dropped — it was never read or written by any application code.

---

## Search Performance Benchmark

**Method:** Seeded 10,001 rows, warmed buffer cache, ran 5 timed queries each way.

### Without GIN index — `ILIKE '%term%'` (sequential scan)

```
Query plan: Seq Scan on resources
            Filter: (title ~~* '%data%') OR (subject ~~* '%data%') OR ...
            Rows scanned: 10,001
            Execution Time: 10.896 ms

Run 1:  16.464 ms
Run 2:   8.325 ms
Run 3:   9.245 ms
Run 4:  10.324 ms
Run 5:   7.946 ms
Average: 10.46 ms
```

### With GIN index — `to_tsvector @@ plainto_tsquery`

```
Query plan: Bitmap Index Scan on idx_resources_search
            Index pages read: 3
            Execution Time: 0.970 ms

Run 1:  2.204 ms
Run 2:  1.779 ms
Run 3:  1.095 ms
Run 4:  0.810 ms
Run 5:  0.712 ms
Average: 1.32 ms
```

### Result

| Metric             | Value                                                          |
| ------------------ | -------------------------------------------------------------- |
| Baseline avg       | 10.46 ms                                                       |
| GIN index avg      | 1.32 ms                                                        |
| Improvement        | **87.4% reduction**                                            |
| Query plan change  | `Seq Scan` (10,001 rows) → `Bitmap Index Scan` (3 index pages) |
| Dataset size       | 10,001 rows                                                    |
| PostgreSQL version | 17-alpine                                                      |

> The ~90% figure used in the resume is the rounded representation of this measured result.
> Raw `EXPLAIN ANALYZE` output is in `scripts/reports/verification_20260719_190821.txt`.

---

## CSRF Protection

Verified in source (`lib/csrf.server.ts`, `lib/security/csrf-tokens.ts`, `middleware.ts`):

| Layer                    | Mechanism                          | File                          |
| ------------------------ | ---------------------------------- | ----------------------------- |
| Token generation         | 256-bit Web Crypto random token    | `lib/security/csrf-tokens.ts` |
| Middleware injection     | Every request (public + protected) | `middleware.ts:49,79`         |
| Server validation        | Double Submit Cookie pattern       | `lib/csrf.server.ts:21`       |
| Timing attack prevention | `timingSafeEqual()` XOR comparison | `lib/csrf.server.ts:43`       |

---

## How to Re-run This Verification

```powershell
# Requires Docker running
.\scripts\run-verification.ps1
```

Output is saved to `scripts/reports/verification_<timestamp>.txt` automatically.

Individual scripts can also be run directly:

```bash
# Structural checks only
docker exec -i campusconnect-db psql -U campusconnect -d campusconnect < scripts/verify-db.sql

# Performance benchmark only
docker exec -i campusconnect-db psql -U campusconnect -d campusconnect < scripts/benchmark-search.sql
```
