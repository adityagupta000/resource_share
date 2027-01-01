# Test Suite

The project uses Jest for API, library, component, integration, security, and
regression tests. Playwright specs live in `tests/e2e/` and run separately.

## Install and run

```bash
npm ci
npm test
```

Useful focused commands:

```bash
npm run test:api
npm run test:lib
npm run test:components
npm run test:integration
npm run test:auth-runtime
npm run test:coverage
npm run test:e2e
```

`test:auth-runtime` uses the isolated Node.js Jest config for tests that need
real Web Crypto/JWT behavior. `test:e2e` starts the app through Playwright's
web-server config and requires a working local database, environment, and
installed browser binaries.

## CI checks

The GitHub Actions workflow runs the lockfile install, dependency audit,
TypeScript typecheck, ESLint, Jest, the isolated auth-runtime suite, and the
production build. E2E tests are kept separate because they require a configured
application and database.

See [docs/TESTING_FRAMEWORK.md](../docs/TESTING_FRAMEWORK.md) for the available
commands and test boundaries.


## Complete tracked test-file inventory

Captured with `git ls-files` at base `80b990f2391a4ddd34d2a6d3d03c7bd5ed37bd41`: 144 test/spec files. This is a file count, not executed test cases; parameterized definitions expand at discovery, database flags can gate cases, and configurations overlap. Purpose text below names the behavior asserted by each file. Detailed environment, mock boundaries, commands and limitations are in [Testing](../docs/TESTING_FRAMEWORK.md). The JavaScript seed-admin logging file is outside the default config's TypeScript-only testMatch; run it explicitly using the command in that guide.

### external-scheduler/test

| Test file | Purpose and representative behavior |
|---|---|
| [external-scheduler/test/index.test.mjs](../external-scheduler/test/index.test.mjs) | GitHub App RSA private keys can be used to create signed JWTs. GitHub App RSA private keys can be used to create signed JWTs; installation token requests use explicit JSON headers and sanitize GitHub rejections |

### tests/api

| Test file | Purpose and representative behavior |
|---|---|
| [tests/api/admin-feedback-resolution.test.ts](api/admin-feedback-resolution.test.ts) | PUT /api/admin/feedback/[id]. rejects a student before opening a transaction; rejects a request for a status other than resolved |
| [tests/api/admin-maintenance-timeline.test.ts](api/admin-maintenance-timeline.test.ts) | admin maintenance timeline endpoint. requires a live signed-in admin before fetching GitHub data; rejects missing and malformed date ranges before data access |
| [tests/api/admin-user-actions.test.ts](api/admin-user-actions.test.ts) | PUT /api/admin/users/[id]. allows an admin to change a role through the database action boundary; rejects missing reasons, invalid roles, and unknown fields |
| [tests/api/admin-user-role.test.ts](api/admin-user-role.test.ts) | PUT /api/admin/users/[id]. allows an admin to change a role through the privileged action function; allows an admin to suspend and restore access with a reason |
| [tests/api/analytics-vitals-rate-limit.test.ts](api/analytics-vitals-rate-limit.test.ts) | POST /api/analytics/vitals. authenticates, limits by account, and forwards only the metric allowlist; rejects unauthenticated direct requests before forwarding |
| [tests/api/api-utils-response.test.ts](api/api-utils-response.test.ts) | withAuth response handling. preserves a handler Response status and body; serializes ordinary data returned by a handler |
| [tests/api/assignments-profile-validation.test.ts](api/assignments-profile-validation.test.ts) | assignment and profile validation. returns 400 for malformed assignment IDs without querying; sets completion time on the server and scopes the update to its owner |
| [tests/api/auth-change-password.test.ts](api/auth-change-password.test.ts) | POST /api/auth/change-password. requires a matching CSRF cookie and header; rejects a weak replacement before password hashing |
| [tests/api/auth-confirmation.test.ts](api/auth-confirmation.test.ts) | email confirmation endpoints. verifies the submitted password and redirects after confirmation; does not call confirmation when the password is missing and preserves the retry link |
| [tests/api/auth-password-reset-request.test.ts](api/auth-password-reset-request.test.ts) | POST /api/auth/reset-password. returns the same response for existing and missing accounts and mails only the existing account; keeps the generic response and logs when delivery fails |
| [tests/api/auth-resend-confirmation.test.ts](api/auth-resend-confirmation.test.ts) | POST /api/auth/resend-confirmation. returns an enumeration-safe response when no pending account exists; resends using the pending account and its latest token |
| [tests/api/auth-reset-password-confirm.test.ts](api/auth-reset-password-confirm.test.ts) | POST /api/auth/reset-password/confirm. returns a field validation error when the new password matches the staff action password; returns 413 without resetting the password for an oversized body |
| [tests/api/auth-session-route.test.ts](api/auth-session-route.test.ts) | GET /api/auth/session. returns only the documented profile fields for a valid session; preserves the unconfirmed flag for an already active session |
| [tests/api/auth-signin-route.test.ts](api/auth-signin-route.test.ts) | POST /api/auth/signin. returns the same generic response and audit category for a wrong password and unknown account; returns 403 with resend support for an unconfirmed account |
| [tests/api/auth-signup-route.test.ts](api/auth-signup-route.test.ts) | POST /api/auth/signup. reports a duplicate email or roll number as a conflict; returns only the public identity after signup |
| [tests/api/authenticated-rate-limit.test.ts](api/authenticated-rate-limit.test.ts) | authenticated operation quotas. isolates user A threshold from user B; allows the same user again after its operation window is reset |
| [tests/api/baseline-node-response.test.ts](api/baseline-node-response.test.ts) | baseline Node route primitives. sets a cookie and returns a parsed non-200 JSON response |
| [tests/api/claims.test.ts](api/claims.test.ts) | transactional claims API. rejects missing fields before opening a transaction; rejects malformed IDs, short descriptions, and oversized claims before rate limiting or SQL |
| [tests/api/feedback-authorization.test.ts](api/feedback-authorization.test.ts) | POST /api/feedback authorization; /feedback/create page authorization. denies moderators before writing or returning feedback; redirects moderators away before rendering the feedback form |
| [tests/api/health-route.test.ts](api/health-route.test.ts) | health endpoints. serves liveness without querying the database; reports ready only when the migration state is true |
| [tests/api/internal-error-redaction.test.ts](api/internal-error-redaction.test.ts) | internal API error responses. returns a generic response and redacts the server error message |
| [tests/api/lost-item-messages-access.test.ts](api/lost-item-messages-access.test.ts) | lost-item message access. returns 401 for a logged-out user; preserves the before-fix disclosure as a regression assertion |
| [tests/api/preview-exit.test.ts](api/preview-exit.test.ts) | POST /api/preview/exit. returns to the homepage when a demo preview has no regular session; returns to the workspace when a regular session is present |
| [tests/api/preview-start.test.ts](api/preview-start.test.ts) | POST /api/preview/start.  |
| [tests/api/private-file-route.test.ts](api/private-file-route.test.ts) | authenticated private-file route. serves a linked file to an authenticated campus member; returns not found when an unrelated member has no linked-file access |
| [tests/api/private-read-data-minimization.test.ts](api/private-read-data-minimization.test.ts) | private item read data minimization. does not select or serialize uploader email; does not select or serialize lost-item owner email |
| [tests/api/private-resource-delete.test.ts](api/private-resource-delete.test.ts) | DELETE /api/resources/[id] private file cleanup. deletes private file data without requiring Supabase credentials; does not query or delete storage after the account limit is reached |
| [tests/api/private-upload-delete.test.ts](api/private-upload-delete.test.ts) | temporary private-file deletion input. does not interpret a legacy path query as a deletable file ID; does not query or delete storage after the account limit is reached |
| [tests/api/private-upload-failure.test.ts](api/private-upload-failure.test.ts) | private upload database failure cleanup. removes uploaded bytes when the inventory insert fails; logs a sanitized database constraint for inventory failures |
| [tests/api/profile-picture.test.ts](api/profile-picture.test.ts) | PATCH /api/profile profile picture ownership. attaches the authenticated user; does not attach another user |
| [tests/api/resource-ratings.test.ts](api/resource-ratings.test.ts) | resource rating APIs. rejects ratings outside the integer 1–5 range; does not query when the shared rating limit is reached |
| [tests/api/resource-verification-permissions.test.ts](api/resource-verification-permissions.test.ts) | PATCH /api/resources/[id] verification permissions. explains that both administrators and moderators can change verification; allows a moderator to change verification with the staff action password |
| [tests/api/resource-views.test.ts](api/resource-views.test.ts) | resource view API. increments once for the authenticated session and returns the count; returns the unchanged count when the session already recorded the resource |
| [tests/api/signout-phase03.test.ts](api/signout-phase03.test.ts) | sign-out revocation contract. revokes the session and clears the local cookie; clears the cookie and reports revocation failure |

### tests/app

| Test file | Purpose and representative behavior |
|---|---|
| [tests/app/admin-page.test.tsx](app/admin-page.test.tsx) | AdminPage data loading. keeps UUIDs out of decoded moderator navigation and serialized props; rejects a UUID cursor in moderator directory and preserves admin UUID navigation |
| [tests/app/admin-sensitive-data.test.tsx](app/admin-sensitive-data.test.tsx) | admin audit and archive data access. denies students before querying admin data; limits moderator audit and archive queries and client props |

### tests/components

| Test file | Purpose and representative behavior |
|---|---|
| [tests/components/admin-feedback-management.test.tsx](components/admin-feedback-management.test.tsx) | FeedbackManagement. offers resolution only for open and in-progress submissions; submits a resolution and refreshes the staff view |
| [tests/components/admin-maintenance-history.test.tsx](components/admin-maintenance-history.test.tsx) | MaintenanceHistory. shows skipped workflow dispatch runs with IST time and a GitHub link; visualizes real run outcomes for each workflow |
| [tests/components/admin-maintenance-sidebar.test.tsx](components/admin-maintenance-sidebar.test.tsx) | maintenance history navigation. shows the link to admins and hides it from moderators and students; activates only Maintenance History on its route |
| [tests/components/admin-user-management.test.tsx](components/admin-user-management.test.tsx) | UserManagement. keeps moderator search and display limited to names and account references; submits role changes and reversible suspension actions with reasons |
| [tests/components/claim-form.test.tsx](components/claim-form.test.tsx) | ClaimForm; when user is the owner. should show ; should not show the claim form |
| [tests/components/claims-list.test.tsx](components/claims-list.test.tsx) | ClaimsList. selects and focuses a pending requester even when they have no messages; requires explicit confirmation before closing an item for new requests |
| [tests/components/date-time-pickers.test.tsx](components/date-time-pickers.test.tsx) | shared date and time pickers. selects date-only values without shifting the calendar day; disables dates before the minimum and offers clear for optional dates |
| [tests/components/delete-confirmation-dialog.test.tsx](components/delete-confirmation-dialog.test.tsx) | DeleteConfirmationDialog. should render when open=true; should not render when open=false |
| [tests/components/item-messages.test.tsx](components/item-messages.test.tsx) | ItemMessages. shows only the active authorized request conversation; keeps unsent text scoped to each selected claimant without sending on switch |
| [tests/components/preview-provider.test.tsx](components/preview-provider.test.tsx) | PreviewProvider. blocks mouse and keyboard file activation before selection and restores focus; cleans up between blocked actions and restores each trigger after dismissal |
| [tests/components/profile-form.test.tsx](components/profile-form.test.tsx) | ProfileForm profile picture save flow. renders a current private profile picture reference; falls back to the profile initial for an unsupported remote picture |
| [tests/components/resource-filters.test.tsx](components/resource-filters.test.tsx) | ResourceFilters. auto-searches after typing and exposes all filters inline; submits a search immediately on Enter |
| [tests/components/theme-toggle.test.tsx](components/theme-toggle.test.tsx) | ThemeToggle. uses the radial reveal on touch devices |
| [tests/components/upcoming-deadlines.test.tsx](components/upcoming-deadlines.test.tsx) | UpcomingDeadlines. labels deadlines by calendar date rather than elapsed 24-hour periods |
| [tests/components/use-form-draft.test.tsx](components/use-form-draft.test.tsx) | useFormDraft. restores only allowed fields from the user-specific tab draft; omits excluded fields when saving and clears drafts on request |

### tests/e2e

| Test file | Purpose and representative behavior |
|---|---|
| [tests/e2e/admin-dashboard-tabs.spec.ts](e2e/admin-dashboard-tabs.spec.ts) | PostgreSQL admin keyset traversal; Admin dashboard tab behavior. PostgreSQL admin keyset traversal; ${tab} ${isAdmin ?  |
| [tests/e2e/admin-dashboard-timing.spec.ts](e2e/admin-dashboard-timing.spec.ts) | Admin dashboard initial-load baseline. Admin dashboard initial-load baseline; loads only the requested tab and records initial HTML payloads |
| [tests/e2e/admin-lost-found.spec.ts](e2e/admin-lost-found.spec.ts) | Admin preview Lost & Found cards do not load thumbnails when filtered. Admin preview Lost & Found cards do not load thumbnails when filtered; real Admin Lost & Found cards omit image requests and wrap long metadata |
| [tests/e2e/assignments.spec.ts](e2e/assignments.spec.ts) | assignments. assignments; creates, updates, completes, and deletes an assignment through the UI |
| [tests/e2e/auth-page-session-guard.spec.ts](e2e/auth-page-session-guard.spec.ts) | direct auth URLs and browser Back remain available for an invalid session. direct auth URLs and browser Back remain available for an invalid session |
| [tests/e2e/auth.spec.ts](e2e/auth.spec.ts) | Authentication Flow. Authentication Flow; Get Started and Sign up links reach the registration page |
| [tests/e2e/dashboard.spec.ts](e2e/dashboard.spec.ts) | Dashboard data and navigation. Dashboard data and navigation; counts all assignment states and keeps the next open deadline visible |
| [tests/e2e/feedback-pagination.spec.ts](e2e/feedback-pagination.spec.ts) | Feedback pagination. Feedback pagination; bounds filtered results and keeps role-scoped totals across live inserts |
| [tests/e2e/feedback-profile.spec.ts](e2e/feedback-profile.spec.ts) | feedback and profile journeys. feedback and profile journeys; submits feedback with subject and priority and persists it after reload |
| [tests/e2e/form-draft-restoration.spec.ts](e2e/form-draft-restoration.spec.ts) | login restores the email draft but never restores the password. login restores the email draft but never restores the password |
| [tests/e2e/lost-found.spec.ts](e2e/lost-found.spec.ts) | Lost & Found conversation privacy. Lost & Found conversation privacy; renders expired lost-item detail only for the owner |
| [tests/e2e/maintenance-history.spec.ts](e2e/maintenance-history.spec.ts) | Admin preview filters its fictional runs without loading live history. Admin preview filters its fictional runs without loading live history; a real Admin sees the same range picker over the existing run loader |
| [tests/e2e/preview-lost-found-images.spec.ts](e2e/preview-lost-found-images.spec.ts) | renders bundled Lost & Found images on cards and details across layouts and themes. renders bundled Lost & Found images on cards and details across layouts and themes |
| [tests/e2e/private-files.spec.ts](e2e/private-files.spec.ts) | private file delivery on the production server; authenticated private-file delivery with disposable PostgreSQL. private file delivery on the production server; keeps public login available while legacy static file URLs return 404 |
| [tests/e2e/resource-detail-timing.spec.ts](e2e/resource-detail-timing.spec.ts) | Resource detail timing sample. Resource detail timing sample; records detail response shape, view increments, and warm browser timings |
| [tests/e2e/resource-search-timing.spec.ts](e2e/resource-search-timing.spec.ts) | Resource search timing sample. Resource search timing sample; records warm browser timings for one fixed search |
| [tests/e2e/resource-views.spec.ts](e2e/resource-views.spec.ts) | Resource detail view counting. Resource detail view counting; counts once per session across refreshes, retries, and concurrent tabs |
| [tests/e2e/resources.spec.ts](e2e/resources.spec.ts) | resources and admin actions. resources and admin actions; creates and edits a rating while preserving its original timestamp |
| [tests/e2e/role-previews.spec.ts](e2e/role-previews.spec.ts) | starts the ${choice.role} preview in the actual dashboard. starts the ${choice.role} preview in the actual dashboard; exiting a demo preview returns to homepage preview choices |
| [tests/e2e/search-literal.spec.ts](e2e/search-literal.spec.ts) | Literal substring search. Literal substring search; resource search keeps literal matching, filters, count, and stable pages |
| [tests/e2e/security.spec.ts](e2e/security.spec.ts) | Security: Route Protection; Security: Admin Route Protection. Security: Route Protection; unauthenticated user is redirected from /dashboard |
| [tests/e2e/shared-toast.spec.ts](e2e/shared-toast.spec.ts) | general authentication failures use the bottom-right 3-second toast. general authentication failures use the bottom-right 3-second toast |
| [tests/e2e/signup-confirmation.spec.ts](e2e/signup-confirmation.spec.ts) | signup, resend, confirmation, reset and session revocation work through Mailpit. signup, resend, confirmation, reset and session revocation work through Mailpit |
| [tests/e2e/staff-action-passwords.spec.ts](e2e/staff-action-passwords.spec.ts) | real admins and moderators require their own action passwords. real admins and moderators require their own action passwords; feedback resolution serializes against concurrent staff revocation |

### tests/integration

| Test file | Purpose and representative behavior |
|---|---|
| [tests/integration/admin-account-actions.integration.test.ts](integration/admin-account-actions.integration.test.ts) | keeps the existing app role usable but unable to run privileged actions. keeps the existing app role usable but unable to run privileged actions; changes roles, revokes sessions on suspension, blocks session use, and restores without reviving sessions |
| [tests/integration/auth-session-revocation.integration.test.ts](integration/auth-session-revocation.integration.test.ts) | accepts an active DB session, then denies the same JWT after sign-out. accepts an active DB session, then denies the same JWT after sign-out; uses the password hash only for verification and returns a safe identity |
| [tests/integration/auth-session-token-digests.integration.test.ts](integration/auth-session-token-digests.integration.test.ts) | migrates existing sessions in place and keeps runtime lookups digest-only. migrates existing sessions in place and keeps runtime lookups digest-only |
| [tests/integration/auth-signup-preservation.integration.test.ts](integration/auth-signup-preservation.integration.test.ts) | preserves validated signup data through the profile trigger and sends to each intended mailbox. preserves validated signup data through the profile trigger and sends to each intended mailbox |
| [tests/integration/auth-token-lifecycle.integration.test.ts](integration/auth-token-lifecycle.integration.test.ts) | stores resent confirmation tokens as digests and consumes them once. stores resent confirmation tokens as digests and consumes them once; stores signup confirmation tokens as digests |
| [tests/integration/data-flow.test.ts](integration/data-flow.test.ts) | Integration: Resource Upload Flow; Integration: Search & Filter Flow. should validate UUID → validate file → validate metadata → generate path; should reject invalid file type in the pipeline |
| [tests/integration/phase03-database-roles.integration.test.ts](integration/phase03-database-roles.integration.test.ts) | uses non-superuser roles without database or RLS bypass privileges. uses non-superuser roles without database or RLS bypass privileges; allows the app role to read migration readiness but denies the cron role |
| [tests/integration/phase07-conversations-postgres.integration.test.ts](integration/phase07-conversations-postgres.integration.test.ts) | isolates two claimant threads and allows only one atomic approval. isolates two claimant threads and allows only one atomic approval; keeps the winning claimant |
| [tests/integration/private-uploads-postgres.integration.test.ts](integration/private-uploads-postgres.integration.test.ts) | serves an active linked resource to authenticated campus members with ranges. serves an active linked resource to authenticated campus members with ranges; retries pending deletions and expired temporary files with the cron database role |
| [tests/integration/required-postgres-env.test.ts](integration/required-postgres-env.test.ts) | required PostgreSQL integration environment guard. allows opt-in suites to skip when the CI enforcement marker is absent; fails when CI enforcement is enabled but the suite flag is missing |
| [tests/integration/revoked-session-route-matrix.test.ts](integration/revoked-session-route-matrix.test.ts) | revoked-session API route matrix.  |
| [tests/integration/server-page-access.integration.test.ts](integration/server-page-access.integration.test.ts) | limits student feedback reads and gives moderators/admins the staff view. limits student feedback reads and gives moderators/admins the staff view; scopes feedback rows and totals to the same role and active filters |

### tests/lib

| Test file | Purpose and representative behavior |
|---|---|
| [tests/lib/admin-action-db-client.test.ts](lib/admin-action-db-client.test.ts) | administrator action database pool. uses a separate fixed action login and calls only the guarded function |
| [tests/lib/admin-pagination.test.ts](lib/admin-pagination.test.ts) | admin pagination boundaries. preserves null and microsecond timestamp cursors independently of missing input; validates role-specific identifiers, tab, direction, shape and bounded input |
| [tests/lib/auth-middleware.test.ts](lib/auth-middleware.test.ts) | requireAuth; setSessionCookie. does not accept caller identity headers without a session cookie; uses the validated session identity instead of forged identity headers |
| [tests/lib/auth-request-body.test.ts](lib/auth-request-body.test.ts) | bounded authentication request bodies. rejects empty and malformed JSON bodies with HTTP 400; accepts a valid JSON body exactly at the 64 KiB boundary |
| [tests/lib/auth-session.test.ts](lib/auth-session.test.ts) | createUserSession IP metadata.  |
| [tests/lib/auth-suspension.test.ts](lib/auth-suspension.test.ts) | suspension-aware session creation. locks the user and checks suspension before inserting a session; does not create a session for a suspended account |
| [tests/lib/authorization.test.ts](lib/authorization.test.ts) | AuthorizationError; ResourceNotFoundError. should create error with default message; should create error with custom message |
| [tests/lib/backup-service-s3.test.ts](lib/backup-service-s3.test.ts) | paired S3 object backups. archives and verifies only objects from the exported database snapshot; reports S3 object-read failures using only an approved code and HTTP status |
| [tests/lib/backup-service.test.ts](lib/backup-service.test.ts) | paired private-file backups. writes a manifest that binds both archives to one backup ID and checksums; reports database connection failures using only a safe code |
| [tests/lib/csrf-ssr.test.ts](lib/csrf-ssr.test.ts) | returns null when document is unavailable during server rendering. returns null when document is unavailable during server rendering |
| [tests/lib/csrf.test.ts](lib/csrf.test.ts) | getCSRFTokenFromCookie; fetchWithCSRF. should return null when document is undefined (SSR); should return null when no csrf cookie exists |
| [tests/lib/database-client-logging.test.ts](lib/database-client-logging.test.ts) | database client operational logs. logs safe operation and error category without SQL, credentials, or error detail |
| [tests/lib/database-client.test.ts](lib/database-client.test.ts) | getDatabaseConfig TLS. uses explicit app credentials outside production when provided; uses a credential-free pooled Neon endpoint with the restricted app login |
| [tests/lib/email-normalization.test.ts](lib/email-normalization.test.ts) | email normalization. trims and lowercases without removing supported punctuation; rejects addresses the auth database schema cannot store |
| [tests/lib/email-service-config.test.ts](lib/email-service-config.test.ts) | confirmation email configuration. allows unauthenticated local Mailpit with the local HTTP origin; requires HTTPS and SMTP credentials for hosted confirmation |
| [tests/lib/email-transport.test.ts](lib/email-transport.test.ts) | SMTP transport security. requires STARTTLS and verifies the SMTP certificate for Brevo; does not log recipients or provider message IDs on success |
| [tests/lib/error-reporting.test.ts](lib/error-reporting.test.ts) | client error reporting. omits messages, component stacks, and sensitive URL query values |
| [tests/lib/file-validation.test.ts](lib/file-validation.test.ts) | validateFileType; document types. should accept PDF files; should accept Word documents (.doc) |
| [tests/lib/generate-secrets.test.ts](lib/generate-secrets.test.ts) | local environment secret generation. writes distinct role passwords and a JWT secret accepted by app policy; refuses to overwrite an existing environment file |
| [tests/lib/jwt-secret.test.ts](lib/jwt-secret.test.ts) | JWT secret configuration and authentication. does not sign tokens or authenticate protected requests when the secret is missing; fails closed with a configuration-specific log for an invalid secret |
| [tests/lib/logger-safe.test.ts](lib/logger-safe.test.ts) | safe error logging. omits error messages and unapproved query context; uses only constrained error codes or error names as categories |
| [tests/lib/maintenance-history.test.ts](lib/maintenance-history.test.ts) | admin maintenance history page data. checks the active session and exact admin role before requesting workflow data; uses the same frozen, date-relative fictional runs for the preview page |
| [tests/lib/maintenance-timeline.test.ts](lib/maintenance-timeline.test.ts) | maintenance timeline ranges and aggregation. uses the frozen IST calendar date for presets and includes twelve month buckets; validates real calendar dates and rejects missing or reversed ranges |
| [tests/lib/preview-auth-boundary.test.ts](lib/preview-auth-boundary.test.ts) | preview session API boundary. never falls through to a real admin session while preview is active; fails closed for an invalid preview cookie even when a real session exists |
| [tests/lib/preview-lost-found-images.test.ts](lib/preview-lost-found-images.test.ts) | preview Lost & Found images. maps only the sample bottle and calculator to bundled image paths |
| [tests/lib/preview-session.test.ts](lib/preview-session.test.ts) | fixed-role preview sessions. rejects a signed token that pairs a fixed role with another subject; rejects invalid and expired tokens |
| [tests/lib/private-file-reference.test.ts](lib/private-file-reference.test.ts) | private file references. recognizes current private file routes |
| [tests/lib/private-file-serving.test.ts](lib/private-file-serving.test.ts) | private file streaming. streams only the requested byte range with private cache headers; serves an image and rejects an unsatisfiable range |
| [tests/lib/private-file-storage.test.ts](lib/private-file-storage.test.ts) | private file cleanup. deletes only an inventoried key under the configured category; deletes generated upload keys as well as migrated UUID-only keys |
| [tests/lib/private-upload-migration.test.ts](lib/private-upload-migration.test.ts) | private upload migration helpers. accepts only the known owner-scoped legacy URL layout; copies verified bytes, records the new link, and retains the original |
| [tests/lib/rate-limit.test.ts](lib/rate-limit.test.ts) | RateLimiter; check. should allow first request; should decrement remaining count |
| [tests/lib/redirect-destination.test.ts](lib/redirect-destination.test.ts) | post-login destination validation.  |
| [tests/lib/resource-uploader-label.test.ts](lib/resource-uploader-label.test.ts) | getUploaderDisplayName. labels resources whose uploader account was deleted as Past user; uses the current profile name for an existing uploader |
| [tests/lib/sanitize.test.ts](lib/sanitize.test.ts) | escapeLikePattern; sanitizeSearchQuery. should return empty string for null/undefined/empty; should return empty for non-string inputs |
| [tests/lib/security-audit-log.test.ts](lib/security-audit-log.test.ts) | security audit writer. stores only the validated identifier, IP, and fixed failure reason; uses a separate category for database failure |
| [tests/lib/security-headers.test.ts](lib/security-headers.test.ts) | setSecurityHeaders. allows only nonce-bearing inline scripts in production; keeps development-only eval and localhost connections |
| [tests/lib/security-rate-limit.test.ts](lib/security-rate-limit.test.ts) | API route rate limits. keeps request counts isolated by route for the same client; does not change quota identity when browser user-agent changes |
| [tests/lib/staff-action-password.test.ts](lib/staff-action-password.test.ts) | staff action-password verification. verifies the acting staff account; fails closed when the staff account has not enrolled |
| [tests/lib/validation.test.ts](lib/validation.test.ts) | createResourceSchema; updateResourceSchema. should accept valid resource data; should accept with optional fields |
| [tests/lib/web-vitals.test.ts](lib/web-vitals.test.ts) | web vitals collection. reports the library |

### tests

| Test file | Purpose and representative behavior |
|---|---|
| [tests/middleware-api-auth.test.ts](middleware-api-auth.test.ts) | API authentication middleware. allows the public landing page in a fresh browser; returns JSON 401 for unauthenticated API requests |

### tests/performance

| Test file | Purpose and representative behavior |
|---|---|
| [tests/performance/performance.test.ts](performance/performance.test.ts) | Performance: Sanitization Functions; Performance: Zod Schema Validation. should handle ${iterations} escapeLikePattern calls under 100ms; should handle ${iterations} sanitizeSearchQuery calls under 200ms |

### tests/regression

| Test file | Purpose and representative behavior |
|---|---|
| [tests/regression/regression.test.ts](regression/regression.test.ts) | Regression: HTML/Accessibility Fixes; Regression: PDF Canvas Concurrency. should not allow dangerous HTML characters in sanitized search; should strip HTML tags from file names (alt text source) |

### tests/scripts

| Test file | Purpose and representative behavior |
|---|---|
| [tests/scripts/check-backup-freshness.test.ts](scripts/check-backup-freshness.test.ts) | backup freshness. uses the latest complete Drive pair and includes the 26-hour boundary; reports no complete pair when an archive has no sidecar |
| [tests/scripts/check-drive-retention.test.ts](scripts/check-drive-retention.test.ts) | Drive retention protection. reports inventory and exact dry-run candidates while protecting both pair files; fails closed if either protected file is absent |
| [tests/scripts/cleanup-service.test.ts](scripts/cleanup-service.test.ts) | one-shot cleanup. drains multiple batches, retries a failed batch, and preserves active files; fails after exhausting retries instead of returning success-shaped output |
| [tests/scripts/database-connection.test.ts](scripts/database-connection.test.ts) | hosted direct database connection settings. uses explicit role credentials and verifies the direct endpoint certificate; rejects embedded credentials, pooler endpoints, and unverified TLS modes |
| [tests/scripts/diagnostic-startup.test.ts](scripts/diagnostic-startup.test.ts) | diagnostic CLI startup validation.  |
| [tests/scripts/package-encrypted-backup.test.ts](scripts/package-encrypted-backup.test.ts) | encrypted backup package validation. accepts only a complete paired set with matching archive checksums; rejects a tampered archive before encryption or upload |
| [tests/scripts/private-object-storage.test.ts](scripts/private-object-storage.test.ts) | private S3-compatible storage. writes private upload bytes with server-side MIME metadata and a SHA-256 digest; streams full and ranged private objects and rejects an invalid range without an S3 read |
| [tests/scripts/seed-admin-logging.test.js](scripts/seed-admin-logging.test.js) | admin provisioning operational logs. keeps database credentials and account addresses out of failure logs |
| [tests/scripts/verify-backup-objects.test.ts](scripts/verify-backup-objects.test.ts) | restored private object verification. verifies the restored object inventory and SHA-256 values; rejects a restored object whose bytes differ from the manifest |
| [tests/scripts/verify-storage-target.test.ts](scripts/verify-storage-target.test.ts) | production storage target guard. accepts the independently expected endpoint host and bucket; rejects a host mismatch |

### tests/security

| Test file | Purpose and representative behavior |
|---|---|
| [tests/security/security.test.ts](security/security.test.ts) | Security: XSS Prevention; Security: SQL Injection Prevention. should strip all script-related content from search queries; should detect malicious content in uploaded text files |

### tests/smoke

| Test file | Purpose and representative behavior |
|---|---|
| [tests/smoke/smoke.test.ts](smoke/smoke.test.ts) | Smoke: Application Health; Smoke: Critical Security Functions. should export all required sanitization functions; should export all required validation schemas |

### tests/uat

| Test file | Purpose and representative behavior |
|---|---|
| [tests/uat/acceptance.test.ts](uat/acceptance.test.ts) | UAT: User Registration; UAT: User Login. AC-1.1: Accept valid email, strong password, name; AC-1.2: Reject weak password (no uppercase) |
