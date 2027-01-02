# Load Testing and Performance

[Admin traversal costs](#administrative-traversal-and-query-costs--2027-01-01) · [Contention recipe](#two-connection-message-admission) · [PostgreSQL investigation](#verified-synthetic-postgresql-investigation--2027-01-01) · [Fresh-checkout benchmark](#fresh-checkout-reproduction)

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

Older browser and first-pagination sections retain their original measurement
context. Phrases such as "current flow" within them refer to the recorded
revision, not present production. The separate dated investigation and admin
keyset sections later in this document describe the current source boundary.
Historical raw browser observations and complete seed/hardware metadata are
not all available; their reported medians/p95 and counts are retained with
that reproducibility limit. Illustrative payload growth and performance targets
are not measured production forecasts.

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
hardware, query plan, and test date. The older isolated browser comparison below is historical; the separately dated PostgreSQL investigation later in this document is a different dataset and measurement boundary.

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

The recorded implementation added request-correlated logs for `/resources` GET requests.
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
The current `components/resources/resource-filters.tsx` debounces text input; changing a filter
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

At the historical measurement checkpoint, telemetry was locally verified only. The current source retains these safe fields, but this document does not establish which release is deployed.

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

## Administrative traversal and query costs — 2027-01-01

Source `173b9bcb8f7402091db13cc4a0c97623f8f218a8`, subsequently merged;
the keyset implementation is unchanged at the documented main base. Existing
`tests/e2e/admin-dashboard-tabs.spec.ts` seeds 10,000 rows per listing:
53 null timestamps, 57 equal `2026-01-01 00:00:00.123456+00` timestamps,
and 9,890 distinct microsecond timestamps. Its SQL derives those partitions
from the row suffix, uses a random run prefix and compares ordered UUIDs
against an independent canonical query. IDs need not be identical across runs
to reproduce the boundary cases. Forward and reverse traversal compare every
page, deduplicate IDs and check no omission for admin and moderator projections.
Smaller fixtures separately cover all-null/non-null/mixed boundaries,
page/page+1, malformed/stale cursor, literal search and precision ties.
Concurrent newer insertion is a separate test, not snapshot isolation.

PostgreSQL 17.12, existing indexes, warmed buffers after traversal;
`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`. These are single reported warm
observations, not medians or causal speed comparisons. The original capped
queries returned only 50/200/100 rows; new queries deliberately fetch one
continuation row and include deterministic UUID tie ordering. Deep boundary
is canonical position 9,000; application keysets do not use OFFSET.

| Listing    | Original execution ms | Revised first ms | Revised deep ms |
| ---------- | --------------------: | ---------------: | --------------: |
| users      |                 0.078 |            0.124 |           0.101 |
| resources  |                 0.107 |            0.167 |           0.257 |
| lost-found |                 0.143 |            0.154 |           0.144 |
| feedback   |                 0.132 |            0.193 |           0.236 |
| audit-log  |                 0.148 |            0.233 |           0.293 |
| archive    |                 4.996 |            6.956 |           1.538 |

Moderator Users navigation adds the account-reference lookup. On 10,000
null-timestamp profiles one final sample measured lookup 9.460 ms, page
3.605 ms, combined sequential Node client wall 19.0345 ms, 51 page rows.
Lookup scanned 10,000, returned one/rejected 9,999, with 531 shared hits/zero
reads. A unique-timestamp lookup measured 0.670 ms. An earlier separate
all-null sample measured 14.162 ms lookup, 2.597 ms page and 21.9477 ms client
wall, with 533 hits. These observations are not combined into one dataset.
LIMIT 2 bounds lookup output, not scan work. Combined wall includes two
roundtrips but excludes auth, profile/totals queries and rendering. Original
raw timing logs are not shipped as clone inputs; these are preserved reported
historical results, with no production scalability or timing guarantee.

To repeat the fixture/traversal without private harnesses, run the full
disposable Chromium suite or the runner's supported focused `-Grep` selection
for `admin-dashboard-tabs.spec.ts` after the documented fixture setup. The
tracked spec includes complete INSERT/UPDATE SQL, expected reference ordering,
both-direction traversal and EXPLAIN construction. Keep real role/nullable
and reference-search assertions unchanged. It emits a new set of timing plans;
do not promise the values above on different hardware.

## Two-connection message admission

The historical five additional trials are described in [Lost & Found](LOST_AND_FOUND.md#transaction-and-concurrency-guarantees).
To inspect the same last-slot contention manually, create synthetic poster
and requester profiles on a fresh disposable database, then use this setup
with your generated UUIDs (illustrative placeholders; replace them with
existing disposable profile/item IDs):

```sql
-- Owner connection: seed the item and claim before the concurrent inserts.
-- Fresh disposable target only: these deliberately unusable login hashes
-- create test identities through the normal profile trigger, not real accounts.
INSERT INTO auth.users(id,email,encrypted_password,raw_user_meta_data)
VALUES ('00000000-0000-4000-8000-000000000001','poster@example.test',
        'not-a-login-password','{"name":"Synthetic Poster"}'::jsonb),
       ('00000000-0000-4000-8000-000000000002','requester@example.test',
        'not-a-login-password','{"name":"Synthetic Requester"}'::jsonb);
INSERT INTO public.lost_items(id,user_id,title,description,category,location,status)
VALUES ('00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000001',
        'Synthetic contention item','Disposable fixture only','other','Test room','found');
INSERT INTO public.claims(item_id,claimer_id,claim_description)
VALUES ('00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000002','Synthetic identifying information');
INSERT INTO public.item_messages(item_id,sender_id,receiver_id,message_text)
VALUES ('00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000002','Poster opens conversation');
-- Separate statement: the AFTER INSERT trigger must open the conversation
-- before the requester's BEFORE INSERT admission check executes.
INSERT INTO public.item_messages(item_id,sender_id,receiver_id,message_text)
VALUES ('00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000001','Requester first message');
```

Open two independent application-role psql sessions to that disposable target.
In session A run BEGIN and the following INSERT, leaving it uncommitted.
In session B run BEGIN and the same INSERT concurrently: it waits on the
item/claim coordination lock. Commit A; B then rechecks and rejects because
the requester now has two messages. Roll back B and verify the count below.
Alternate which session wins in successive trials and create a new item/claim
for each; do not reset a live conversation to manufacture test capacity.

```sql
BEGIN;
INSERT INTO public.item_messages(item_id,sender_id,receiver_id,message_text)
VALUES ('00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000001','Concurrent last-slot attempt');
-- A: COMMIT after B is attempting its insert. B: ROLLBACK after rejection.
SELECT count(*) FROM public.item_messages
WHERE item_id='00000000-0000-4000-8000-000000000003'
  AND sender_id='00000000-0000-4000-8000-000000000002';
```

Expected final requester count is two, with one of the two competing inserts
accepted. The poster branch is exempt from the two-message count cap. This
demonstrates one controlled ordering and database behavior; the automated
integration suite additionally exercises conflicting approvals and rollback.
It does not establish global serialization or exactly-once message delivery.

The public setup SQL was checked again against disposable PostgreSQL 17.12:
five new two-connection last-slot trials each admitted one insert, rejected
the competitor and left two requester messages. These new checks are separate
from the five historical trials above. Poster opening and requester insertion
must be separate statements so the opening AFTER trigger runs before the
requester's admission check; a combined multi-row insert is rejected with
`CONVERSATION_CLOSED`. The documented setup preserves that ordering.

## Verified synthetic PostgreSQL investigation — 2027-01-01

Source `7635281bbd66165922917aa48becbf1e272dce3e`; the database/search implementation remains unchanged at documentation base `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`. This investigation is separate from the historical PostgreSQL 16.16 report above: cross-environment timing differences are not evidence of a regression. No candidate index was deployed.

PostgreSQL 17.12 Alpine x86-64, pg_trgm 1.6; Windows Intel Core i5-1340P, 16 logical processors and approximately 16 GB host RAM. Docker 29.10.2 exposed 16 CPUs and 8,139,239,424 guest-memory bytes with no explicit per-container CPU/memory cap. This is finite guest memory, not unlimited capacity. Host utilization was not pinned; no competing build/browser benchmark was intentionally started. The existing PostgreSQL image and initialized schema with 19 forward migrations were reused in a fresh isolated project.

Baseline resource heap/index/total bytes at 100,000 rows were 37,707,776 / 57,786,368 / 95,543,296; candidate 37,707,776 / 77,881,344 / 115,638,272. Additional indexes: title 4,513,792, description 13,787,136, subject 1,794,048 bytes. Sum 20,094,976 / 1,048,576 = 19.1640625 MiB, rounded half-up to six decimal places 19.164063 MiB. At 5,000 rows the extra indexes used 1,613,824 bytes = 1.5390625 MiB. These are pg_relation_size/index measurements, not filesystem allocation or production growth forecasts.

### Dataset and SQL semantics

The executable recipe below contains the exact deterministic generator and actual COUNT/joined SELECT. It seeds 100 synthetic profiles and separately 5,000 and 100,000 resources. Numeric modulo rules determine category/semester/branch, null descriptions/uploaders/timestamps and timestamp ties. One in ten titles has algorithm; one in five subjects has computer science; each 10,000th row has needleterm and literal punctuation except where the explicit description-null rule applies. IDs and synthetic file references use fixed historical seed strings solely to reproduce the deterministic dataset. Baseline and candidate have identical ordered resource identities, counts and page identities for every case/size; null uploader LEFT JOIN and unverified catalog visibility remain unchanged. The main 5,000-row rare/literal cases intentionally have zero matches; an additional preserved 5,000-row supplement used one rare/literal match and is not substituted for those zero-match cases.

The route has no verified-only/status predicate, uses literal escaped ILIKE over title/description/subject, exact category/semester/branch filters and newest-first created_at DESC,id ASC. Null timestamps sort first under PostgreSQL DESC. Counts have no profile join or ordering. Result SELECT includes the actual LEFT JOIN/projection and page-size 12, clamping page 500 to available pages. Administrative search is a different role-filtered keyset workload and is not represented by this catalog benchmark.

Three warmups and five measured EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) runs per query/state; custom plans on both measured clients, ANALYZE after index state changes. Values below are PostgreSQL Execution Time, excluding planning, Node roundtrip, auth, rendering and transfer. The JSON recipe also records planning and client times separately. Warm buffers only, no forced cold-cache experiment and no forced index path. shared_buffers=128 MiB, work_mem=4 MiB, max_parallel_workers_per_gather=2, fsync/synchronous_commit on, default random_page_cost=4/seq_page_cost=1.

### Raw query execution samples

Five observations per cell in milliseconds, in collection order. Median = middle of the five sorted values. These complete query observations support the summaries without requiring private files.

|   Rows | Case / kind         | Existing samples                            | Candidate samples                           | Medians existing → candidate (ms) | Matches |
| -----: | ------------------- | ------------------------------------------- | ------------------------------------------- | --------------------------------- | ------: |
|   5000 | algorithm / count   | 8.593, 13.184, 10.769, 8.239, 9.182         | 0.980, 1.376, 1.033, 0.959, 1.114           | 9.182 → 1.033                     |     500 |
|   5000 | algorithm / select  | 8.716, 9.804, 11.743, 10.374, 10.530        | 2.576, 2.355, 2.860, 2.312, 2.411           | 10.374 → 2.411                    |     500 |
|   5000 | computer / count    | 10.256, 12.414, 9.179, 9.563, 10.790        | 2.233, 1.901, 1.979, 2.255, 2.303           | 10.256 → 2.233                    |    1000 |
|   5000 | computer / select   | 21.908, 16.110, 14.282, 11.461, 12.052      | 5.071, 4.064, 3.847, 5.134, 5.120           | 14.282 → 5.071                    |    1000 |
|   5000 | needle / count      | 8.237, 7.235, 7.834, 10.085, 7.390          | 0.100, 0.105, 0.100, 0.094, 0.094           | 7.834 → 0.100                     |       0 |
|   5000 | needle / select     | 13.759, 11.901, 10.633, 9.319, 13.239       | 0.192, 0.213, 0.130, 0.132, 0.149           | 11.901 → 0.149                    |       0 |
|   5000 | literal / count     | 9.863, 9.452, 9.013, 8.863, 13.552          | 0.112, 0.111, 0.122, 0.163, 0.136           | 9.452 → 0.122                     |       0 |
|   5000 | literal / select    | 9.255, 14.555, 9.853, 11.046, 9.766         | 0.158, 0.145, 0.137, 0.195, 0.149           | 9.853 → 0.149                     |       0 |
|   5000 | filtered / count    | 0.508, 0.851, 0.658, 0.526, 0.849           | 0.783, 0.876, 0.645, 0.695, 0.613           | 0.658 → 0.695                     |      29 |
|   5000 | filtered / select   | 0.670, 0.658, 0.619, 0.607, 0.900           | 0.679, 0.744, 1.071, 0.936, 0.921           | 0.658 → 0.921                     |      29 |
|   5000 | deep500 / count     | 8.109, 8.561, 10.178, 9.202, 9.263          | 0.666, 0.558, 0.505, 0.497, 0.854           | 9.202 → 0.558                     |     500 |
|   5000 | deep500 / select    | 11.135, 17.064, 14.674, 17.200, 13.896      | 1.544, 1.322, 1.776, 1.462, 1.417           | 14.674 → 1.462                    |     500 |
|   5000 | none / count        | 10.029, 8.778, 8.179, 9.550, 11.289         | 11.878, 8.348, 10.647, 8.028, 8.159         | 9.550 → 8.348                     |       0 |
|   5000 | none / select       | 11.449, 10.294, 16.893, 10.026, 11.546      | 11.225, 8.119, 9.613, 12.511, 11.463        | 11.449 → 11.225                   |       0 |
|   5000 | short / count       | 11.009, 11.603, 8.335, 7.981, 6.837         | 16.153, 7.302, 12.491, 9.447, 8.326         | 8.335 → 9.447                     |    4735 |
|   5000 | short / select      | 0.139, 0.265, 0.145, 0.147, 0.160           | 0.145, 0.311, 0.227, 0.162, 0.272           | 0.147 → 0.227                     |    4735 |
|   5000 | uppercase / count   | 7.881, 8.534, 9.942, 11.091, 10.551         | 0.093, 0.109, 0.111, 0.142, 0.086           | 9.942 → 0.109                     |       0 |
|   5000 | uppercase / select  | 12.755, 13.542, 10.347, 16.877, 12.320      | 0.169, 0.167, 0.150, 0.165, 0.158           | 12.755 → 0.165                    |       0 |
|   5000 | unfiltered / count  | 0.407, 0.418, 0.648, 0.523, 0.510           | 0.445, 0.604, 0.390, 0.459, 0.712           | 0.510 → 0.459                     |    5000 |
|   5000 | unfiltered / select | 0.165, 0.174, 0.159, 0.144, 0.179           | 0.152, 0.129, 0.115, 0.121, 0.154           | 0.165 → 0.129                     |    5000 |
| 100000 | algorithm / count   | 218.062, 238.374, 201.194, 187.470, 188.105 | 14.718, 12.166, 11.409, 10.298, 10.750      | 201.194 → 11.409                  |   10000 |
| 100000 | algorithm / select  | 0.382, 0.374, 0.394, 0.367, 0.411           | 16.661, 18.479, 27.966, 20.515, 23.264      | 0.382 → 20.515                    |   10000 |
| 100000 | computer / count    | 250.078, 225.041, 368.144, 233.945, 197.216 | 43.659, 42.989, 43.542, 40.463, 49.111      | 233.945 → 43.542                  |   20000 |
| 100000 | computer / select   | 0.337, 0.408, 0.328, 0.399, 1.015           | 62.723, 54.976, 54.508, 79.390, 70.763      | 0.399 → 62.723                    |   20000 |
| 100000 | needle / count      | 199.012, 194.045, 190.278, 239.236, 224.572 | 0.346, 0.505, 0.328, 0.328, 0.360           | 199.012 → 0.346                   |      10 |
| 100000 | needle / select     | 228.085, 198.433, 200.360, 220.502, 215.090 | 0.448, 0.548, 0.499, 0.573, 0.420           | 215.090 → 0.499                   |      10 |
| 100000 | literal / count     | 198.428, 252.568, 270.429, 280.083, 198.068 | 0.831, 1.025, 1.214, 0.964, 0.892           | 252.568 → 0.964                   |      10 |
| 100000 | literal / select    | 220.795, 270.150, 252.782, 255.091, 219.709 | 1.038, 0.701, 0.701, 0.580, 0.631           | 252.782 → 0.701                   |      10 |
| 100000 | filtered / count    | 11.243, 15.604, 13.787, 10.433, 12.271      | 16.513, 14.564, 16.257, 19.219, 20.571      | 12.271 → 16.513                   |     587 |
| 100000 | filtered / select   | 21.434, 19.080, 23.386, 23.770, 14.931      | 14.304, 13.575, 14.283, 14.502, 14.339      | 21.434 → 14.304                   |     587 |
| 100000 | deep500 / count     | 193.181, 242.313, 238.706, 222.813, 194.770 | 15.230, 15.420, 11.043, 12.178, 17.274      | 222.813 → 15.230                  |   10000 |
| 100000 | deep500 / select    | 230.099, 299.060, 227.726, 244.510, 215.346 | 49.658, 44.751, 26.633, 28.223, 26.765      | 230.099 → 28.223                  |   10000 |
| 100000 | none / count        | 205.731, 175.076, 181.980, 173.349, 173.158 | 0.273, 0.254, 0.243, 0.249, 0.236           | 175.076 → 0.249                   |       0 |
| 100000 | none / select       | 226.941, 226.361, 222.104, 319.215, 237.411 | 0.281, 0.351, 0.270, 0.264, 0.246           | 226.941 → 0.270                   |       0 |
| 100000 | short / count       | 186.281, 205.937, 184.082, 190.936, 166.794 | 160.095, 170.344, 170.418, 183.973, 151.052 | 186.281 → 170.344                 |   94706 |
| 100000 | short / select      | 0.413, 0.457, 0.453, 0.644, 0.551           | 0.690, 0.483, 0.469, 0.531, 0.395           | 0.457 → 0.483                     |   94706 |
| 100000 | uppercase / count   | 183.702, 167.999, 186.420, 188.724, 219.593 | 0.171, 0.196, 0.195, 0.158, 0.226           | 186.420 → 0.195                   |      10 |
| 100000 | uppercase / select  | 198.005, 294.381, 326.497, 178.321, 216.814 | 0.223, 0.514, 0.337, 0.230, 0.237           | 216.814 → 0.237                   |      10 |
| 100000 | unfiltered / count  | 19.843, 20.236, 18.232, 14.004, 16.348      | 14.486, 13.216, 12.156, 8.547, 11.311       | 18.232 → 12.156                   |  100000 |
| 100000 | unfiltered / select | 1.235, 1.345, 1.035, 1.111, 0.870           | 0.403, 0.406, 0.408, 0.480, 0.348           | 1.111 → 0.406                     |  100000 |

### Interpretation and retained decision

At 100,000 rows selective SELECT 215.090 → 0.499 ms and COUNT 199.012 → 0.346 ms; literal SELECT 252.782 → 0.701 ms. Algorithm first-page SELECT regressed 0.382 → 20.515 ms while its COUNT improved 201.194 → 11.409 ms. Page-500 SELECT improved 230.099 → 28.223 ms; filtered COUNT regressed 12.271 → 16.513 ms. Preserve the adverse cases: no universal improvement was demonstrated.

Representative preserved 100K plans show baseline common first pages using the created_at ordered index and incremental sort/early limit; candidate algorithm/computer first pages choose trigram BitmapOr/heap matching followed by ordering/join work rather than retaining that cheap early-stop path. Selective/literal candidates use the three-column BitmapOr to avoid the large baseline scan. Filtered counts already benefit from B-tree filtering; added trigram bitmap work did not universally improve them. Plans are observations of this fixture/statistics, not an invented universal optimizer rule. The recipe saves all full JSON plans for inspection. Same-plan timing differences can reflect cache/statistics/sample variation.

Retain the existing schema: selective gains coexist with common/filtered regressions, extra storage, write cost and unknown production catalog/query frequency/selectivity/read-write mix. No production capacity or latency is established. Revisit sustained measured search latency, material catalog growth and verified selective-query/read-write patterns that justify maintenance/storage cost. Trigram indexes are neither universally required nor universally inappropriate. Any future migration needs a separately reviewed deployment/rollback and extension availability check.

### Paired write observations

Two 100K-row tables copied with baseline indexes, matching owner foreign key and updated_at trigger; only candidate adds the three trigram indexes. Each INSERT generates 5,000 new deterministic rows beyond 100,000; UPDATE modifies title, description and subject for 5,000 UUID-ordered existing rows. Five warmups then ten samples per arm/operation, alternating order. Each EXPLAIN ANALYZE statement runs inside BEGIN/ROLLBACK; VACUUM ANALYZE occurs outside timing before each sample. Counts remain 100K. Commit/fsync cost is excluded, while rollback/index/WAL history can still affect later samples. These are statement costs, not committed write throughput.

| Operation / arm          | Ten execution samples (ms)                                                                  | Median (ms) |
| ------------------------ | ------------------------------------------------------------------------------------------- | ----------: |
| insert / write_base      | 251.196, 364.238, 278.020, 287.194, 265.493, 320.045, 263.662, 232.209, 229.326, 328.924    |     271.757 |
| insert / write_candidate | 511.424, 472.820, 465.953, 475.596, 424.800, 469.265, 545.886, 514.789, 481.383, 425.647    |     474.208 |
| update / write_base      | 1461.290, 821.511, 350.350, 433.725, 246.135, 332.680, 222.190, 514.101, 228.822, 299.976   |     341.515 |
| update / write_candidate | 1243.018, 1283.306, 1142.426, 693.655, 640.255, 533.540, 828.485, 653.635, 871.660, 568.561 |     761.070 |

Insert median unrounded baseline 271.7565 ms versus candidate 474.208 ms: overhead = (474.208 − 271.7565) / 271.7565 × 100 = 74.497390…%, rounded one decimal 74.5%. Update 341.515 → 761.070 ms: (761.070 − 341.515) / 341.515 × 100 = 122.851119…%, rounded one decimal 122.9%. The printed 271.757 baseline is rounded only for the three-decimal display; calculate from unrounded observations. For ten samples median is the mean of sorted positions five and six.

General formulas: MiB = bytes / 1,048,576; speed ratio = baseline duration / candidate duration; latency reduction (%) = (baseline − candidate) / baseline × 100; write overhead (%) = (candidate − baseline) / baseline × 100. A speed ratio is not a percentage reduction; negative latency reduction means a slower candidate.

### Fresh-checkout reproduction

Use only a NEW EMPTY disposable loopback database initialized through the [documented PostgreSQL recipe](TESTING_FRAMEWORK.md#real-postgresql-verification-on-windows-powershell). Keep the generated DB owner and app-role variables in the current process; do not load hosted credentials. This script truncates synthetic resources and creates experimental tables/indexes, so never run it on development data you need or production. It refuses a non-loopback host, missing explicit confirmation, or any pre-existing auth user. Do not run other benchmarks/builds alongside it. It requires only tracked dependencies plus the code block here; neither ignored local SQL file is required.

Save the following block as `search-benchmark.cjs` at the isolated clone root, then run:

```powershell
$env:BENCHMARK_DISPOSABLE_CONFIRM='yes'
node search-benchmark.cjs
if ($LASTEXITCODE) { throw 'Benchmark failed; preserve the JSON/log and inspect' }
```

It writes `search-benchmark-results.json` with environment, settings, exact SQL/parameters, distributions, plans, all observations and identity signatures. The three candidate definitions are `CREATE INDEX cc_p06_resources_<column>_trgm ON resources USING gin (<column> gin_trgm_ops)` for title, description and subject; the function below emits them explicitly per column. It drops the catalog candidate indexes between sizes. Experimental write tables remain until this disposable project is torn down using the same Compose identity/env; never leave them in an application database. The historical execution used the same SQL/sample boundaries; the explicit confirmation/empty-user guard below is an added safety precondition, not a timing optimization.

```javascript
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  os = require("node:os");
const { Client } = require("pg");
const root = process.cwd(),
  env = process.env;
if (
  env.BENCHMARK_DISPOSABLE_CONFIRM !== "yes" ||
  !["127.0.0.1", "localhost"].includes(env.DB_HOST)
)
  throw Error(
    "Use a new empty loopback disposable database and explicit confirmation",
  );
const conf = {
  host: env.DB_HOST,
  port: +(env.DB_TEST_PORT || env.DB_PORT),
  database: env.DB_NAME,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  ssl: false,
};
const owner = new Client(conf),
  app = new Client({
    ...conf,
    user: "campusconnect_app_login",
    password: env.DB_APP_PASSWORD,
  });
const out = {
  method: {
    queryWarmups: 3,
    queryRuns: 5,
    writeWarmups: 5,
    writeRuns: 10,
    pageSize: 12,
    cache: "warmed only, no forced index, no cold cache",
    writes:
      "paired tables; each statement EXPLAIN ANALYZE in BEGIN/ROLLBACK; excludes commit; alternating baseline/candidate; VACUUM ANALYZE before each sample; rollback can still cause WAL/index churn",
  },
  environment: {
    node: process.version,
    cpus: os.cpus().map((x) => x.model),
    hostTotalBytes: os.totalmem(),
  },
  datasets: [],
  writes: [],
};
function save() {
  fs.writeFileSync(
    root + "/search-benchmark-results.json",
    JSON.stringify(out, null, 2),
  );
}
const hash = (x) =>
  crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
async function oq(sql, values = []) {
  return (await owner.query(sql, values)).rows;
}
const fields =
  "id,title,description,category,subject,semester,branch,file_url,file_name,file_size,file_type,uploaded_by,created_at,verified";
function generator(n, start = 0) {
  return `SELECT md5('cc-p06-resource-'||i)::uuid,
 'Campus resource '||i||CASE WHEN i%10=0 THEN ' algorithm' ELSE ' course' END||CASE WHEN i%10000=0 THEN ' needleterm' ELSE '' END,
 CASE WHEN i%17=0 THEN NULL ELSE repeat(md5(i::text),2+(i%5)::int)||CASE WHEN i%10000=0 THEN ' literal 100%_'||chr(92) ELSE ' educational notes' END END,
 (ARRAY['notes','pyq','assignment','books'])[1+(i%4)::int],
 CASE WHEN i%5=0 THEN 'computer science' ELSE 'mathematics' END,
 CASE WHEN i%31=0 THEN NULL ELSE 1+(i%8)::int END,
 CASE WHEN i%37=0 THEN NULL ELSE (ARRAY['CSE','ECE','ME','IT'])[1+((i/8)%4)::int] END,
 '/disposable/cc-p06/'||i,'resource-'||i||'.pdf',1024,'application/pdf',
 CASE WHEN i%101=0 THEN NULL ELSE md5('cc-p06-user-'||(1+i%100))::uuid END,
 CASE WHEN i%997=0 THEN NULL ELSE timestamptz '2026-01-01 00:00:00+00'+((i/3)::text||' seconds')::interval END,i%7=0
 FROM generate_series(${start + 1},${start + n}) g(i)`;
}
const defs = ["title", "description", "subject"];
async function indexes(table, on) {
  for (const col of defs) {
    const name = `cc_p06_${table}_${col}_trgm`;
    await oq(
      on
        ? `CREATE INDEX ${name} ON ${table} USING gin (${col} gin_trgm_ops)`
        : `DROP INDEX IF EXISTS ${name}`,
    );
  }
}
function query(c, count, total) {
  const values = [],
    where = [];
  if (c.filtered) {
    values.push("notes", 5, "ECE");
    where.push("r.category=$1", "r.semester=$2", "r.branch=$3");
  }
  if (c.term !== null) {
    values.push("%" + c.term.replace(/[\\%_]/g, "\\$&") + "%");
    const p = "$" + values.length;
    where.push(
      `(r.title ILIKE ${p} ESCAPE chr(92) OR r.description ILIKE ${p} ESCAPE chr(92) OR r.subject ILIKE ${p} ESCAPE chr(92))`,
    );
  }
  const w = where.length ? "WHERE " + where.join(" AND ") : "";
  if (count)
    return { text: `SELECT COUNT(*) AS count FROM resources r ${w}`, values };
  const page = Math.min(c.page || 1, Math.max(1, Math.ceil(total / 12)));
  values.push(12, (page - 1) * 12);
  return {
    text: `SELECT r.*,p.id as profile_id,p.name as profile_name,p.profile_picture,p.semester as profile_semester,p.branch as profile_branch FROM resources r LEFT JOIN profiles p ON r.uploaded_by=p.id ${w} ORDER BY r.created_at DESC,r.id ASC LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
    page,
  };
}
async function explain(client, q) {
  const t = performance.now();
  const r = await client.query(
    "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + q.text,
    q.values,
  );
  return { clientMs: performance.now() - t, plan: r.rows[0]["QUERY PLAN"][0] };
}
(async () => {
  await owner.connect();
  await app.connect();
  if (+(await oq("SELECT count(*) FROM auth.users"))[0].count !== 0)
    throw Error(
      "Database must be empty of users; create another disposable project",
    );
  out.environment.version = await oq("SELECT version()");
  out.environment.settings = await oq(
    "SELECT name,setting,unit FROM pg_settings WHERE name IN ('shared_buffers','work_mem','maintenance_work_mem','max_parallel_workers_per_gather','effective_cache_size','random_page_cost','seq_page_cost','jit','fsync','synchronous_commit','wal_level','plan_cache_mode') ORDER BY name",
  );
  out.environment.tables = await oq(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE '%migration%'",
  );
  out.environment.migrations = await oq(
    "SELECT * FROM public.campusconnect_migration_state",
  );
  out.environment.migrationInventory = await oq(
    "SELECT * FROM public.campusconnect_schema_migrations ORDER BY 1",
  );
  out.environment.baselineIndexes = await oq(
    "SELECT indexname,indexdef FROM pg_indexes WHERE tablename='resources' ORDER BY indexname",
  );
  out.environment.constraints = await oq(
    "SELECT conname,pg_get_constraintdef(oid) def FROM pg_constraint WHERE conrelid='public.resources'::regclass",
  );
  out.environment.policies = await oq(
    "SELECT * FROM pg_policies WHERE tablename IN ('resources','profiles')",
  );
  out.environment.roles = await oq(
    "SELECT rolname,rolbypassrls FROM pg_roles WHERE rolname LIKE 'campusconnect%'",
  );
  out.environment.extensionsBefore = await oq(
    "SELECT extname,extversion FROM pg_extension",
  );
  await oq("CREATE EXTENSION IF NOT EXISTS pg_trgm");
  out.environment.extensionsAfter = await oq(
    "SELECT extname,extversion FROM pg_extension",
  );
  await app.query("SET plan_cache_mode=force_custom_plan");
  await owner.query("SET plan_cache_mode=force_custom_plan");
  await oq(
    `INSERT INTO auth.users(id,email,encrypted_password,raw_user_meta_data) SELECT md5('cc-p06-user-'||i)::uuid,'cc-p06-'||i||'@example.test','not-a-login-password',jsonb_build_object('name','Synthetic profile '||i) FROM generate_series(1,100) g(i)`,
  );
  const cases = [
    { name: "algorithm", term: "algorithm" },
    { name: "computer", term: "computer" },
    { name: "needle", term: "needleterm" },
    { name: "literal", term: "100%_\\" },
    { name: "filtered", term: "algorithm", filtered: true },
    { name: "deep500", term: "algorithm", page: 500 },
    { name: "none", term: "unmatchablezxyz" },
    { name: "short", term: "al" },
    { name: "uppercase", term: "NEEDLETERM" },
    { name: "unfiltered", term: null },
  ];
  for (const n of [5000, 100000]) {
    await oq("TRUNCATE resources CASCADE");
    await oq(`INSERT INTO resources(${fields}) ${generator(n)}`);
    await oq("VACUUM ANALYZE resources");
    const d = {
      n,
      profiles: 100,
      distribution: await oq(
        "SELECT count(*)::int rows,count(*) FILTER(WHERE description IS NULL)::int null_description,count(*) FILTER(WHERE uploaded_by IS NULL)::int null_uploader,count(*) FILTER(WHERE created_at IS NULL)::int null_created,min(length(title)) title_min,max(length(title)) title_max,avg(length(description)) description_avg,min(length(description)) description_min,max(length(description)) description_max FROM resources",
      ),
      categories: await oq(
        "SELECT category,semester,branch,count(*)::int n FROM resources GROUP BY 1,2,3 ORDER BY 1,2,3",
      ),
      states: [],
    };
    out.datasets.push(d);
    const expected = {};
    for (const state of ["baseline", "trigram"]) {
      if (state === "trigram") await indexes("resources", true);
      await oq("ANALYZE resources");
      const s = {
        state,
        storage: await oq(
          "SELECT pg_relation_size('resources') heap_bytes,pg_indexes_size('resources') index_bytes,pg_total_relation_size('resources') total_bytes",
        ),
        indexes: await oq(
          "SELECT indexrelname,pg_relation_size(indexrelid) bytes FROM pg_stat_user_indexes WHERE relname='resources' ORDER BY 1",
        ),
        queries: [],
      };
      d.states.push(s);
      for (const c of cases) {
        const cq = query(c, true);
        const total = +(await app.query(cq.text, cq.values)).rows[0].count;
        const sq = query(c, false, total);
        const allText = sq.text.replace(/ LIMIT \$\d+ OFFSET \$\d+$/, "");
        const allValues = sq.values.slice(0, -2);
        const all = (await app.query(allText, allValues)).rows.map((x) => x.id);
        const ids = (await app.query(sq.text, sq.values)).rows.map((x) => x.id);
        const signature = {
          total,
          allHash: hash(all),
          pageHash: hash(ids),
          ids,
          page: sq.page,
        };
        if (state === "baseline") expected[c.name] = signature;
        else if (JSON.stringify(expected[c.name]) !== JSON.stringify(signature))
          throw Error("Result mismatch " + n + " " + c.name);
        for (const [kind, q] of [
          ["count", cq],
          ["select", sq],
        ]) {
          for (let i = 0; i < 3; i++) await explain(app, q);
          const samples = [];
          for (let i = 0; i < 5; i++) samples.push(await explain(app, q));
          s.queries.push({ case: c.name, kind, ...q, ...signature, samples });
        }
        console.log(n, state, c.name, total);
        save();
      }
      if (state === "trigram") await indexes("resources", false);
    }
  }
  for (const t of ["write_base", "write_candidate"]) {
    await oq(`CREATE TABLE ${t}(LIKE resources INCLUDING ALL)`);
    await oq(
      `ALTER TABLE ${t} ADD FOREIGN KEY(uploaded_by) REFERENCES profiles(id) ON DELETE SET NULL`,
    );
    await oq(
      `CREATE TRIGGER cc_p06_updated BEFORE UPDATE ON ${t} FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()`,
    );
    await oq(`INSERT INTO ${t} SELECT * FROM resources`);
    await oq(`VACUUM ANALYZE ${t}`);
  }
  await indexes("write_candidate", true);
  out.writeIndexes = await oq(
    "SELECT tablename,indexname,indexdef FROM pg_indexes WHERE tablename LIKE 'write_%' ORDER BY 1,2",
  );
  for (const operation of ["insert", "update"]) {
    for (let i = -5; i < 10; i++) {
      for (const t of i % 2 === 0
        ? ["write_base", "write_candidate"]
        : ["write_candidate", "write_base"]) {
        await oq(`VACUUM ANALYZE ${t}`);
        let sql =
          operation === "insert"
            ? `INSERT INTO ${t}(${fields}) ${generator(5000, 100000)}`
            : `UPDATE ${t} SET title=title||' revised',description=coalesce(description,'')||' revised',subject=subject||' revised' WHERE id IN (SELECT id FROM ${t} ORDER BY id LIMIT 5000)`;
        await owner.query("BEGIN");
        try {
          const sample = await explain(owner, { text: sql, values: [] });
          if (i >= 0)
            out.writes.push({ operation, table: t, run: i, ...sample });
        } finally {
          await owner.query("ROLLBACK");
        }
        save();
      }
      if (i >= 0) console.log("write", operation, i);
    }
  }
  out.finalCounts = await oq(
    "SELECT (SELECT count(*) FROM resources) resources,(SELECT count(*) FROM write_base) baseline,(SELECT count(*) FROM write_candidate) candidate",
  );
  out.correctness =
    "all ordered IDs and page IDs/counts equal for every case and both sizes";
  save();
  console.log("COMPLETE");
})()
  .catch((e) => {
    console.error(e.message, e.code);
    out.error = { message: e.message, code: e.code };
    save();
    process.exitCode = 1;
  })
  .finally(async () => {
    await app.end();
    await owner.end();
  });
```

A comparable result means matching semantics, counts, ordered identities and measurement boundaries, not identical durations. Historical raw JSON and plans were independently retained; this public procedure is sufficient to collect a new inspectable dataset. Exact original PostgreSQL 16.16 seeds/raw observations were not preserved in the older report, so full byte-for-byte historical reproduction is unavailable.
