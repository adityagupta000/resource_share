# Load Testing & Performance

> Performance benchmarks and optimisation strategies for CampusConnect

---

## Performance Targets

| Metric                    | Target | Measured |
| ------------------------- | ------ | -------- |
| Time to Interactive       | <3s    | ~2.5s    |
| First Contentful Paint    | <1.5s  | ~1.2s    |
| Largest Contentful Paint  | <2.5s  | ~2.0s    |
| Cumulative Layout Shift   | <0.1   | ~0.05    |
| Interaction to Next Paint | <200ms | ~150ms   |
| API response time (P95)   | <200ms | ~120ms   |
| Database query time       | <50ms  | ~30ms    |

---

## Search Performance (Measured)

Full benchmark documented in [VERIFICATION.md](../VERIFICATION.md) and `scripts/reports/verification_20260719_190821.txt`.

| Method                                       | Dataset     | Average time        |
| -------------------------------------------- | ----------- | ------------------- |
| `ILIKE '%term%'` (sequential scan)           | 10,001 rows | 10.46 ms            |
| `to_tsvector @@ plainto_tsquery` (GIN index) | 10,001 rows | 1.32 ms             |
| **Improvement**                              |             | **87.4% reduction** |

---

## Database Optimisations

### Indexes (55 total)

**GIN full-text indexes (5):**

- `idx_resources_search` — covers `title + subject + description`
- `idx_lost_items_search` — covers `title + description`
- 3 additional GIN indexes on other tables

**Composite indexes (examples):**

- `idx_resources_category_created` — `(category, created_at DESC)`
- `idx_resources_semester_created` — `(semester, created_at DESC)` partial
- `idx_assignments_user_status_due` — `(user_id, status, due_date)` — 3-column
- `idx_lost_items_status_created` — `(status, created_at DESC)`
- `idx_sessions_token` — fast token lookup on every request
- `idx_sessions_user_expires` — `(user_id, expires_at)` for session cleanup

### Triggers (14 total)

Automated denormalisation to avoid expensive JOINs:

- `update_rating_trigger` — recalculates `average_rating` on INSERT/UPDATE/DELETE
- `update_message_count_trigger` — maintains `message_count` on `lost_items`
- `set_lost_item_expiry` — sets `expires_at = now() + 7 days` on INSERT
- Timestamp triggers (`updated_at`) on all mutable tables

---

## Application-Level Caching

Uses Next.js `unstable_cache` with tag-based invalidation:

| Data            | TTL          | Invalidated by         |
| --------------- | ------------ | ---------------------- |
| Profiles        | 3600s (1 hr) | Profile update         |
| Resources list  | 60s          | Any resource write     |
| Resource detail | 300s (5 min) | Resource update/delete |
| Assignments     | 60s          | Any assignment write   |
| Dashboard stats | 60s          | Any write              |
| Lost items      | 60s          | Any item write         |

On mutation: `revalidateTag(tag)` + `revalidatePath(path)` — stale data is gone immediately.

---

## Frontend Optimisations

- **Next.js standalone output** — minimal image size (~150–200 MB)
- **SWC compiler** — faster than Babel
- **Code splitting** — automatic per-route
- **Image optimisation** — `next/image` with priority for above-fold images
- **Font display swap** — `next/font` with `display: 'swap'`
- **Tailwind CSS v4** — JIT compiler, only used classes included

---

## Running Performance Tests

```bash
# Jest performance tests
npm test -- tests/performance/

# Database benchmark
docker exec -i campusconnect-db psql -U campusconnect -d campusconnect \
  < scripts/benchmark-search.sql
```

---

## Re-running the Full Benchmark

```powershell
# Requires Docker running with data loaded
.\scripts\run-verification.ps1
```

Output saved to `scripts/reports/verification_<timestamp>.txt`.

---

## Related Documentation

- [VERIFICATION.md](../VERIFICATION.md) — full measured results
- [Testing Framework](TESTING_FRAMEWORK.md) — test setup
- [Architecture](ARCHITECTURE.md) — caching architecture
