# Load Testing and Performance

- [Targets](#targets) · [Run existing performance checks](#run-existing-performance-checks) · [Package D isolated comparison (December 2026)](#package-d-isolated-comparison-december-2026)
- [Resource search request trace (local disposable run)](#resource-search-request-trace-local-disposable-run) · [Resource search SQL and disposable PostgreSQL plans](#resource-search-sql-and-disposable-postgresql-plans) · [Resource detail and view-count trace](#resource-detail-and-view-count-trace)
- [Admin dashboard active-tab load sample](#admin-dashboard-active-tab-load-sample) · [List pagination inventory and first implementation](#list-pagination-inventory-and-first-implementation) · [Related documentation](#related-documentation)

The targets below are goals, not verified measurements for the current
checkout. Benchmark the deployment environment before using them for capacity
planning.

The measurements below are historical local/disposable observations. A
section that does not record its source SHA or observation date is not evidence
for the current release revision. Resource-search behavior was checked against
review base `381ee0ea20391b1f442e1a8e08072c0b5437a604`; the date and source
revision for the older local query-plan samples were not recorded.

## Targets

| Metric                    | Target |
| ------------------------- | ------ |
| Time to Interactive       | <3s    |
| First Contentful Paint    | <1.5s  |
| Largest Contentful Paint  | <2.5s  |
| Cumulative Layout Shift   | <0.1   |
| Interaction to Next Paint | <200ms |
| API response time (P95)   | <200ms |
| Database query time       | <50ms  |

## Run existing performance checks

```bash
npm test -- tests/performance/
```

The previously documented legacy `scripts/benchmark-search.sql` is not present
in this revision. The obsolete one-command verification wrapper was removed
because it also depended on absent legacy SQL checks. Do not recreate or run
that benchmark against `campusconnect_demo` or a hosted/production database:
the recorded version mutated an index and seed rows, and its different
ILIKE/full-text query shapes did not produce a valid route-search comparison.

For reproducible database results, record the dataset size, PostgreSQL version,
hardware, query plan, and test date. The isolated Package D comparison below is
the current measured report; it is not a production benchmark.

## Package D isolated comparison (December 2026)

This is a local, isolated comparison of PR #6's first-parent revision
`c9257723d919d7c65f015a56945827eb7b124016` and merged revision
`b8034537b6af8e430ec994aef79a425553d716fc`. It is not a production or Render
measurement. Both production-mode app builds used the same Playwright Chromium
context, synthetic student session, warmed disposable PostgreSQL database,
localhost host, and dataset (3 profiles, 12 resources, 7 assignments). Search
used `search=synt`, page 1, page size 12, with other filters unset. Samples
alternated revision order; there were 20 sequential warm requests per revision
and route. No backup or cleanup overlapped. Timings are milliseconds and shown
as before median/p95 → after median/p95. SQL is calls per request; response size
is encoded body bytes.

<details>
<summary>Measurement setup, results and interpretation</summary>

| Route           |                Useful content |              Browser TTFB |               Server elapsed | SQL calls |    Pool checkout wait |              DB round-trip |  Response bytes |
| --------------- | ----------------------------: | ------------------------: | ---------------------------: | --------: | --------------------: | -------------------------: | --------------: |
| Dashboard       | 169.38/234.67 → 157.44/210.88 |     33.2/48.8 → 25.2/39.8 |    51.88/92.94 → 42.02/87.47 |    13 → 9 | 2.53/4.45 → 1.49/3.32 |  50.01/85.18 → 34.08/59.81 | 16,193 → 16,194 |
| Resource search | 406.42/649.98 → 379.35/580.91 |   82.1/156.8 → 77.4/159.2 |  59.62/133.07 → 68.10/134.20 |     5 → 4 | 1.87/6.24 → 1.98/6.31 |  23.12/70.13 → 24.53/95.29 |   9,707 → 9,709 |
| Resource detail | 362.78/440.62 → 364.78/418.36 | 146.2/197.9 → 108.9/149.1 | 106.48/173.78 → 91.17/162.03 |    11 → 6 | 2.02/4.20 → 1.97/4.14 | 82.20/151.60 → 33.81/60.50 |   6,459 → 6,457 |

The first dashboard navigation after each app process was freshly started is
reported separately (one sample per revision, not included above): useful
content 1,973 ms before and 641 ms after; TTFB 1,042 ms and 379 ms. The database
was already warm, so these are cold-app-pool observations, not cold-database,
Render-wake, or statistically comparable cold-start results. The detail preview
request was blocked equally on both revisions to measure SSR only; storage time
is not included.

Regression checks passed on both revisions:

- Synthetic student A and B each saw their own assignments and not the other's.
- Database and dashboard assignment counts matched: A had 3 open/2 completed;
  B had 1 open/1 completed.
- A student was redirected from `/admin`; the admin could reach all six tabs.
- A deliberate authenticated resource detail visit incremented views exactly
  once (41 to 42).
- Partial-word search `synt` returned the synthetic resource.

The merged change reduced SQL calls for all three measured routes. Dashboard
median useful-content time improved by about 7%; resource-search median by
about 7%, with server and DB medians slightly higher; detail median useful
content was effectively unchanged while its p95 improved. The resource-search
figure is an end-to-end route measurement on a 12-resource dataset, not an
`EXPLAIN` result or evidence about substring-search index performance. Keep the
merged change; these isolated results do not establish production impact.

**Production status: authenticated measurement pending.** Render's deployment
page showed `Deploy succeeded | Live`, source prefix `b803453`, deployed
December 1, 2026 at 10:23:39 PM GMT+5:30. The user-provided full Live SHA,
`b8034537b6af8e430ec994aef79a425553d716fc`, matches that source prefix.

A single low-volume navigation to `/dashboard` on December 2 at about
03:02 UTC encountered Render's free-instance wake-up interstitial and then
redirected to `/auth/login`. This browser context had no authenticated
synthetic-student session. It is a wake-up observation, not an authenticated
route sample; no production TTFB or user-visible timing result is claimed from
it. Do not treat isolated measurements as production results.

</details>

## Resource search request trace (local disposable run)

The current branch adds request-correlated logs for `/resources` GET requests.
The proxy generates a UUID request ID and passes it to the server components;
the database logs safe `SELECT` labels, pool checkout wait, and SQL execution
duration. Layout and page component elapsed times are separate events. The
timing test reports browser TTFB, response download, encoded body size, and
the time until its content locators pass. No query text or parameters are
logged, and this route does not use a transaction client.

<details>
<summary>Measurement setup, results and interpretation</summary>

Both samples used a synthetic student, `/resources?search=synt&page=1&pageSize=12`,
and the same disposable dataset (3 profiles, 12 resources, 7 assignments), with
3 warmups and 20 sequential samples:

| Metric (ms unless noted) | Before telemetry p50/p95 | After telemetry p50/p95 |
| ------------------------ | -----------------------: | ----------------------: |
| Useful content           |            216.7 / 274.6 |           197.5 / 228.4 |
| Browser TTFB             |             59.4 / 115.1 |             53.3 / 80.3 |
| Response download        |              57.6 / 97.0 |             34.7 / 62.0 |
| Layout + page elapsed    |             not measured |             26.6 / 38.3 |
| SQL execution, summed    |             not measured |             21.7 / 33.7 |
| Pool checkout, summed    |             not measured |               0.7 / 1.1 |
| Response body bytes      |            9,333 / 9,344 |           9,334 / 9,342 |

After-instrumentation request IDs correlated 20/20 browser samples with four
SELECTs each (two layout/auth and two resource-search queries). The measured
server-component time is the sum of the layout and page events, not total
platform request time. At the server boundary, SQL execution is the largest
measured contributor; pool waiting is negligible. The browser content-ready
tail after response completion is larger, but includes Playwright locator and
automation overhead and is not a standalone browser-render measurement. The
before/after figures are small, sequential local samples and do not establish
an instrumentation performance effect or production impact. This trace used
only 12 resources and is not evidence for a search index or a large-catalog
query plan.

</details>

## Resource search SQL and disposable PostgreSQL plans

The [resources page](<../app/(dashboard)/resources/page.tsx>) builds the same
`WHERE` predicates for its parameterized `COUNT` and result `SELECT`. The
normalized shape below shows all supported filters; when a filter is absent its
predicate and parameter are omitted, so later placeholder numbers shift down.

<details>
<summary>Measurement setup, results and interpretation</summary>

```sql
SELECT COUNT(*) AS count
FROM resources r
WHERE r.category = $1
  AND r.semester = $2
  AND r.branch = $3
  AND (
    r.title ILIKE $4 ESCAPE chr(92)
    OR r.description ILIKE $4 ESCAPE chr(92)
    OR r.subject ILIKE $4 ESCAPE chr(92)
  );
```

```sql
SELECT
  r.*,
  p.id AS profile_id,
  p.name AS profile_name,
  p.profile_picture,
  p.semester AS profile_semester,
  p.branch AS profile_branch
FROM resources r
LEFT JOIN profiles p ON r.uploaded_by = p.id
WHERE r.category = $1
  AND r.semester = $2
  AND r.branch = $3
  AND (
    r.title ILIKE $4 ESCAPE chr(92)
    OR r.description ILIKE $4 ESCAPE chr(92)
    OR r.subject ILIKE $4 ESCAPE chr(92)
  )
ORDER BY r.created_at DESC, r.id ASC
LIMIT $5 OFFSET $6;
```

The actual query is parameterized through the
[database client](../lib/database/client.ts); these examples contain no
interpolated user values. Category and branch are exact matches; semester is
applied only for values 1–8. A nonempty search value is wrapped as
`%${escapeLikePattern(search)}%`, and [escapeLikePattern](../lib/sanitize.ts)
escapes `\`, `%`, and `_`. Thus search is a case-insensitive literal substring over title,
description, or subject, not full-text token search and not user-controlled
wildcard syntax. The same predicates scope the exact count. The profile join is
left-outer so a resource remains visible without an uploader profile. Results
are ordered newest first with an ID tie-breaker; page size defaults to 12 and
is capped at 50, and the route clamps an out-of-range page to the last page.
The search field is submitted by Enter or the Search button; changing a filter
resets the page, page links preserve the active filters, and Clear filters
returns to the unfiltered catalog. The range is shown when multiple pages
exist, and a zero-row result shows the existing “No resources found” state.
The `uploaded=true` banner does not affect either query.

For example, the all-filter parameter order is category, semester, branch,
escaped search pattern; the result query then appends limit and offset. A raw
search input of `100%_\` becomes the bound pattern `%100\%\_\\%`. The
corresponding `ESCAPE chr(92)` makes punctuation literal while parameters stay
bound.

### Measurement setup

Plans were collected in an isolated local Docker PostgreSQL 16.16 database
with `pg_trgm` 1.6 enabled. No production database or credentials were used,
and the legacy benchmark was not run.
The dataset had 100,000
synthetic resource rows and 100 synthetic profiles, with the current resource
columns and current B-tree/full-text indexes. It included 10,000 `algorithm`
matches, 19,988 `computer` matches, 10 `needleterm` matches, and 10 rows
matching the literal punctuation pattern. The filtered case
`category=notes, semester=3, branch=CSE, search=algorithm` matched 156 rows.
Page size was 12; the deep-page case was page 500 (offset 5,988) for
`algorithm`.

The candidate was three additional per-column GIN trigram indexes on
`title`, `description`, and `subject`; data was unchanged and `ANALYZE` was
run after each index state. Parameterized prepared statements used
`plan_cache_mode=force_custom_plan`. For each measured query, three warm-up
plans were followed by five `EXPLAIN (ANALYZE, BUFFERS)` runs; table values
below are medians of PostgreSQL execution time, not browser latency. Warm
samples had zero shared reads. The container used `shared_buffers=128MB`,
`work_mem=4MB`, and up to two parallel workers.
Container CPU/memory allocation and host hardware were not pinned or recorded;
these results are local plan comparisons, not capacity or production-latency
forecasts.

### COUNT plans

`COUNT` scans only `resources`; it has no profile join, result ordering, or
pagination. “Hits” is the root plan's shared-buffer hits in a representative
warm plan; shared reads were zero.

| Search case          | Matching rows | Existing indexes: scan / median / hits |    Plus trigram indexes: scan / median / hits |
| -------------------- | ------------: | -------------------------------------: | --------------------------------------------: |
| `algorithm`          |        10,000 |   Sequential scan / 229.003 ms / 5,000 |    `BitmapOr` + heap scan / 29.578 ms / 5,085 |
| `computer`           |        19,988 |   Sequential scan / 190.311 ms / 5,000 |    `BitmapOr` + heap scan / 23.137 ms / 5,082 |
| `needleterm`         |            10 |   Sequential scan / 207.183 ms / 5,000 |        `BitmapOr` + heap scan / 0.083 ms / 55 |
| Literal `100%_\`     |            10 |   Sequential scan / 165.415 ms / 5,000 |       `BitmapOr` + heap scan / 0.953 ms / 124 |
| Filtered `algorithm` |           156 |    B-tree `BitmapAnd` / 6.356 ms / 840 | B-tree + trigram `BitmapAnd` / 7.416 ms / 299 |

The trigram `BitmapOr` combines the three text-column indexes for the OR
predicate. The filtered count also combines the category, semester, and branch
indexes; in this fixture, adding the trigram bitmap did not improve its median.

### Result SELECT plans

| Search case                  | Matches / rows returned |                                Existing indexes: scan and sort / median |              Plus trigram indexes: scan and sort / median |
| ---------------------------- | ----------------------: | ----------------------------------------------------------------------: | --------------------------------------------------------: |
| `algorithm`, page 1          |             10,000 / 12 |                     Ordered index scan plus incremental sort / 0.283 ms |         Same ordered scan and incremental sort / 0.251 ms |
| `computer`, page 1           |             19,988 / 12 |                     Ordered index scan plus incremental sort / 0.223 ms |         Same ordered scan and incremental sort / 0.296 ms |
| `needleterm`, page 1         |                 10 / 10 |              Parallel sequential scan, hash join, quicksort / 60.913 ms | Trigram bitmap heap scan, hash join, quicksort / 0.335 ms |
| Literal `100%_\`, page 1     |                 10 / 10 |              Parallel sequential scan, hash join, quicksort / 54.290 ms | Trigram bitmap heap scan, hash join, quicksort / 0.588 ms |
| Filtered `algorithm`, page 1 |                156 / 12 |                     Ordered index scan plus incremental sort / 1.232 ms |         Same ordered scan and incremental sort / 1.393 ms |
| `algorithm`, page 500        |             10,000 / 12 | `idx_resources_created_at_desc` scan plus incremental sort / 137.500 ms |       Same ordered scan and incremental sort / 158.115 ms |

The common-term first-page query stops quickly using the ordering index, so
trigram indexes do not improve that result query. Selective and punctuation
result queries switch from sequential scanning to a bitmap of the three
trigram indexes, then sort the small matching set. The deep page still walks
the ordering index and incrementally sorts matches to skip the 5,988 preceding
rows; the trigram indexes were not selected for that plan. The exact count
still benefits for unfiltered deep-page searches. The small timing differences
on plans that did not change are not evidence of a stable regression or gain.

### Index cost and recommendation

On the same 100,000-row fixture, the three new indexes occupied 15,802,368
bytes (15.07 MiB): title 4,120,576 bytes, description 9,109,504 bytes, and
subject 2,572,288 bytes. Baseline resource heap/index/total storage was
40,960,000 / 25,894,912 / 66,904,064 bytes; with the trigram indexes it was
40,960,000 / 41,697,280 / 82,706,432 bytes. This is about 61% more index
storage and 24% more total storage for this fixture.

A separate paired-table write probe used the same 100,000 rows and baseline
indexes, with or without the three trigram indexes. `EXPLAIN ANALYZE` measured
5,000-row insert and update statements inside transactions that were rolled
back; each had five warm-ups and ten measured runs. Median statement times
were 165.145 ms vs 335.155 ms for inserts (+103%), and 376.079 ms vs
648.491 ms for updates changing title, description, and subject (+72%). These
are disposable statement-execution samples only: commit/fsync time is not
included, and the percentages are not production write forecasts. Inserts
must maintain all three extra indexes; updates to an indexed text field must
maintain its trigram index, adding CPU, index writes, and WAL.

**Recommendation:** the measured plans support considering three trigram
indexes when substring searches over a catalog of this scale are frequent and
the read benefit justifies the measured storage and write cost. This is not a
universal win: filtered searches and ordering-driven result pages did not
benefit in this fixture. Do not deploy from this synthetic result alone;
validate search frequency, data volume, and write impact in a representative
staging environment first. No index migration was created or applied here, and
search semantics remain unchanged.

If approved later, the [hosted DB operator](../scripts/hosted-db-operator.sh)
executes `.sql` migrations with `psql --file` without wrapping the file in a
transaction. A forward migration can therefore enable `pg_trgm` and issue separate
`CREATE INDEX CONCURRENTLY` statements for each column index (no surrounding
`BEGIN`/`COMMIT`), then verify the indexes are valid and run `ANALYZE`.
Concurrent index builds still consume I/O and require the measured additional
storage. Rollback is three `DROP INDEX CONCURRENTLY IF EXISTS` statements;
leave the extension installed unless it is confirmed to have no other
dependents. No production migration or data operation was performed.

### Legacy benchmark clarification

The historical benchmark description compares an `ILIKE '%data%'` query with a different
`to_tsvector(...) @@ plainto_tsquery(...)` query. The full-text GIN index is not
used by the route's `ILIKE` predicates, and dropping it does not make the route
query a valid “without-index” comparison. Its former
8–10 ms vs 0.7–1.0 ms and “90% reduction” output was not an apples-to-apples
speed result and must not be used to claim resource-search performance.

</details>

## Resource detail and view-count trace

The query and latency measurements in this section are historical and predate
review-branch commit `e2912b7` (migration
`20261208_resource_view_session_dedup.up.sql`). They describe the earlier
per-page-mount behavior, not the current counting rule. The reviewed behavior
increments once per resource per authenticated session: refreshes, retries,
and concurrent tabs in that session deduplicate; a separate signed-in session
can add one more view. Preview visits, prefetches, failed reads, and document
previews do not count. The current deduplication lifecycle and regression
coverage are in the resource-view commit and migration.

In the measured earlier flow, the detail page used its initial resource
projection, including the uploader `LEFT JOIN`, metadata, rating average, and
current views. After the page was authorized and rendered, the client sent the
authenticated view request; its atomic `UPDATE ... RETURNING views` returned
404 if the resource was deleted before the update. The returned count updated
the display without re-reading the resource or uploader join.

<details>
<summary>Measurement setup, results and interpretation</summary>

The repeated full-resource lookup was already removed in the current worktree
before this measurement task began. The original implementation in `HEAD`
performed the initial resource SELECT, the atomic view UPDATE, and a second
full resource/uploader SELECT before the ratings SELECT. Counting the shared
authentication and profile reads, that was 6 SQL statements per successful
detail visit. The current flow performs 4 SELECTs for the page (session,
dashboard profile, resource projection, ratings) and 1 UPDATE from the view
endpoint: 5 statements total, with no second resource join.

The after sample used the same route, student role, production-mode local app,
Chromium, warmed disposable PostgreSQL, dataset dimensions (3 profiles, 12
resources, 7 assignments), and 20 sequential warm visits as the existing
Package D comparison above. It added one synthetic rating to record rating
display in the response shape; this means byte-for-byte response-size
comparison is not meaningful. Three warmups preceded the 20 samples. The
client view update was included in the separate `view count ready` measure.
No preview/file transfer was included.

| Metric                                   |     Existing baseline p50/p95 | Current local p50/p95 |
| ---------------------------------------- | ----------------------------: | --------------------: |
| SQL statements per successful visit      |                         6 / 6 |                 5 / 5 |
| Useful detail fields ready (ms)          |                 364.8 / 418.4 |         147.8 / 184.0 |
| Updated view count visible (ms)          |       not separately measured |         154.1 / 204.1 |
| Browser TTFB (ms)                        |                 108.9 / 149.1 |           34.6 / 54.2 |
| Server layout + page elapsed (ms)        |                  91.2 / 162.0 |           24.0 / 43.1 |
| Pool checkout summed across queries (ms) |                     2.0 / 4.1 |             0.6 / 1.0 |
| SQL execution summed across queries (ms) |                 not separated |           15.7 / 43.1 |
| Encoded response bytes                   | 6,457 (single recorded value) |         6,558 / 6,563 |

The existing baseline timings are the recorded Package D detail samples, not a
fresh replay of the old source. The current test asserts title, subject, 4.0
average rating, one review, zero downloads, uploader name, file type, and the
incremented count. Its observed response shape was the synthetic title,
“Timing subject”, rating 4.0, one review, zero downloads, 23 views after the
warmups and samples, the uploader name, and a visible file-type label. Server
traces correlate all 20 measured page requests with their view request: four
labeled page SELECTs and one labeled view-count UPDATE each. The timing
decrease is observed, not attributable solely to the one-query reduction: the
old and new detail-ready assertions are not identical, and the new sample has
one synthetic rating. Body byte counts are shown for context, not as a
like-for-like comparison. The stable finding is the one-statement reduction;
no optimization beyond removing the duplicate lookup is proposed.

The disposable detail test also deletes the synthetic uploader and verifies
that the retained resource renders as “Past user”. Before session
deduplication, view-boundary coverage verified owner visits and reloads count
and simultaneous requests both increment. The resource-view commit replaces
that expectation with once-per-session behavior, including concurrent request
deduplication and separate-session increments. The file preview/download
handlers were not changed.

The telemetry is local-only verification so far. It has not been deployed;
if deployed, these fields will be emitted to application logs. Review and
explicit approval are required before production deployment.

Resume with a small, low-volume synthetic-student sample after the backup and
cleanup windows and with an authenticated test session available. If TTFB is
still high, correlate safe request IDs with server elapsed time, pool checkout
wait, and SQL execution time to separate app/database handling from
browser-to-origin delay.

</details>

## Admin dashboard active-tab load sample

The admin page now authorizes the user and role before resolving the requested
tab or querying admin data. A validated `tab` query parameter selects one list;
the default is `users`. Tab clicks update the URL and navigate through the
existing App Router model. Unknown or repeated tab values fall back to `users`.
The summary still shows total users, resources, lost-and-found items, and open
feedback, calculated together in one aggregate statement.

<details>
<summary>Measurement setup, results and interpretation</summary>

The before/after sample used the production-mode app and disposable PostgreSQL,
an authenticated synthetic admin, and 12 synthetic rows per list plus student
and moderator fixtures. Counts include the shared session and dashboard-profile
queries. Response size is the initial HTML body from Playwright, with encoded
bytes from browser navigation timing.

| Navigation                                           | SQL queries | HTML body bytes | Encoded body bytes |
| ---------------------------------------------------- | ----------: | --------------: | -----------------: |
| Before: `/admin`, Users active, all tab lists loaded |          14 |          91,208 |             14,960 |
| After: `/admin`, Users active                        |           4 |          60,822 |             10,955 |
| After: `/admin?tab=resources`, Resources active      |           4 |          87,444 |             10,602 |

Before the change, tab selection was client-only and the server ignored tab
URLs; its initial Users response queried all six tab lists, the assignments
count, and five separate visible/unused summary counts. The old route therefore
has no independently addressable secondary-tab baseline; it shipped the
all-data page regardless of which client tab was clicked. The default response
is directly comparable: the new request makes 10 fewer SQL statements and
sends 30,386 fewer HTML bytes (4,005 fewer encoded bytes). Each new default or
secondary tab request uses one active-list query and one summary query, in
addition to the two shared authentication/profile reads.

The disposable browser check passed direct resource-tab URLs and click
navigation, validated all four displayed totals against PostgreSQL, confirmed
that a student is redirected before list/totals queries, and checked that a
moderator's audit view omits IP details while an admin's view retains them.
The server-page integration suite also passed all eight tests, including the
moderator/admin field projections and invalid-tab fallback. These are local
synthetic results only; no production timings or data were used.

</details>

## List pagination inventory and first implementation

The inventory below traces the rendered server-page reads and the current
client expectations. The assignment and feedback APIs are write-only for
collection requests; pagination is being added at the server-rendered page
boundary rather than changing the supported API contract.

<details>
<summary>Measurement setup, results and interpretation</summary>

| List surface                         | Existing filters and permission scope                                                          | Order, bound, and total                                                                                                                             | Payload/caller expectations                                                                                                                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/assignments`                       | Authenticated user's own assignments; optional `status` and `priority`                         | `due_date ASC`; no tie-breaker, limit, or total query. Stats are calculated in memory from the filtered result.                                     | Returns complete assignment rows, including descriptions. The page needs filtered status/overdue totals; status updates and deletion operate on visible item IDs. Growth is unbounded per user.           |
| `/feedback`                          | Admins/moderators see all feedback; students see only their own. Optional `type` and `status`. | Previously `created_at DESC`, no tie-breaker or limit, and no displayed total.                                                                      | Full descriptions are included in every rendered row. Staff need the cross-user queue; students need access to all their own submissions and current statuses. This is the first-PR slice.                |
| Resource detail ratings              | All ratings for one resource, joined with reviewer name and profile picture.                   | `created_at DESC`; no tie-breaker, limit, or list total. Resource-level average and rating count are stored separately.                             | The client renders every review and finds the current user's review in the full list to prefill edits. A future ratings page must separately retain that user's review when its page does not include it. |
| Lost-item detail messages and claims | Owners see all messages/claims for an item; claimants see only their own conversation/claim.   | Messages `sent_at ASC`; claims `claimed_at DESC`; neither list is paginated or has a separate total.                                                | The owner can switch conversations; the message count is per active conversation. The detail page also finds the user's claim. Messages and claim descriptions can grow per item.                         |
| `/resources`                         | Category, semester, branch, literal search; public authenticated resource catalog.             | Exact count with matching filters; default 12, maximum 50; `created_at DESC, id ASC`.                                                               | Already paginated with filter-preserving links and range totals.                                                                                                                                          |
| `/lost-and-found`                    | Active/not-expired items plus optional status, category, and literal search.                   | Exact count with matching filters; default 12, maximum 50; `created_at DESC, id ASC`.                                                               | Already paginated with filter-preserving links and range totals.                                                                                                                                          |
| Dashboard recent lists               | Current user's resources and assignments.                                                      | Recent resources and both assignment lists are limited to 5; assignment orders include `id` tie-breakers. Aggregate assignment counts are separate. | Already bounded dashboard previews; not the full collection views.                                                                                                                                        |
| Admin tabs                           | Role-specific projections are preserved.                                                       | Active-tab query is capped at 50 users/resources/lost items/feedback, 200 audit events, or 100 archived items; no page links or list totals.        | Client search only searches the returned “latest N” rows, so older records are not reachable from these lists. These bounded-but-truncated admin lists are a separate follow-up.                          |

### Feedback first-PR sample

The staff feedback page was selected because its existing query spans every
submitter and returns full descriptions, whereas assignments are scoped to one
user, ratings to one resource, and the catalog pages already have pagination.
The existing staff and student permission scopes and `type`/`status` filters
are unchanged. Pages now contain 20 rows, sort by `created_at DESC, id ASC`,
and expose totals from the same role/filter scope. Filter changes reset the
page; page links retain filters and browser history. Invalid pages clamp to the
last page (or page 1 for an empty result); the existing empty state remains.

For a comparable disposable Chromium/PostgreSQL sample, the test inserted 123
matching staff-visible feedback rows (all with equal timestamps and synthetic
~1.1 KB descriptions), plus 37 rows outside the selected filters. The old
unbounded page returned 123 matching rows and 685,052 HTML bytes. The paginated
page returned 20 rows and 139,201 HTML bytes: 103 fewer rows and 545,851 fewer
bytes (79.7%). The observed sample is about 5.6 KB of HTML per matching row;
this is an illustrative synthetic growth rate, not a production estimate.

The direct page SQL count changes from two statements (role lookup and full
list) to three (role lookup, scoped count, bounded page query); the unchanged
session/authentication read is excluded from both counts. Exact totals still
require scanning the filtered set. No latency improvement is claimed. The
disposable test also verified duplicate timestamps, first/last and out-of-range
pages, filter retention/reset, navigation history, an insert between page
reads, the student-vs-moderator row and total scopes, and an empty result.
Neither production data nor credentials were used.

</details>

## Related documentation

- [Testing](TESTING_FRAMEWORK.md)
- [Architecture](ARCHITECTURE.md)
