# Features

> Overview of all features in CampusConnect

---

## 1. Study Resource Sharing

Students upload and share study materials: notes, past papers (PYQs), assignments, books.

**Capabilities:**

- Upload validated documents (max 50 MB) and images (max 10 MB) to private local storage
- Categorize by type (notes, PYQ, assignment, book) and tag by subject, semester, branch
- Case-insensitive literal-substring search across title, subject, and description
- Filter by category, semester, and branch; results use fixed newest-first ordering (`created_at DESC, id ASC`) with no user-selectable resource sort
- Peer reviews: authenticated users can rate another user's resource (1–5) with an optional comment; uploaders cannot rate their own resources
- One rating per user/resource; reviewers can update their own rating via PATCH
- Resources retained after uploader deletion remain rateable and display the uploader as "Past user"
- Automatic `average_rating` recalculation trigger on INSERT/UPDATE/DELETE
- PDF preview with custom viewer
- Administrator and moderator verification for quality control; staff mutations require the separate action password
- Download tracking
- View counts increment once per resource per signed-in session after a successful authenticated resource-detail visit. Refreshes, retries, and additional tabs in that session do not add another view; a separate signed-in session can. Preview visits, prefetches, failed reads, and document previews do not count. The deduplication row is retained for the referenced session/resource lifetime and cascades when either row is deleted, including session revocation.

---

## 2. Assignment Tracker

Personal task management for academic assignments.

**Capabilities:**

- Create assignments with title, description, due date
- Priority levels: low, medium, high
- Status tracking: pending, in-progress, completed
- Subject tagging and filtering
- Filter and sort by priority, status, or due date
- CSRF-protected on all write operations

---

## 3. Lost & Found

Campus-wide item recovery system with automated lifecycle management.

**Capabilities:**

- Post lost or found items with description, images, category, location, optional reward
- 7-day automatic expiry from posting date; 24-hour expiry after claim
- Daily Compose cleanup archives expired items and removes queued private files at 02:00 UTC
- Context-aware claim form:
  - For **LOST** items: "Have Information?" — provide sighting details
  - For **FOUND** items: "Claim This Item" — prove ownership
- One claim per user per item; owners cannot claim their own items
- Claim status: pending / approved / rejected
- Direct messaging between item owner and claimant
  - 2-message limit per requester (DB trigger enforced)
  - Real-time message count display
  - Profile pictures and names in thread

---

## 4. Feedback System

Bug reports and feature requests from students and staff.

**Capabilities:**

- Submit feedback with type (`bug`, `feature`, `report`, or `other`), subject,
  and description
- Students see only their own submissions
- Admins and moderators review all feedback; students see their own status
- Staff can resolve feedback from `open` or `in-progress`; `resolved` is
  idempotent and `closed` feedback cannot be reopened
- CSRF-protected feedback mutations

---

## 5. Profile Management

User profiles with role-based access control.

**Roles:** student, moderator, admin

**Editable profile fields:** name, roll number, semester, branch and avatar; the profile PATCH schema does not accept bio.

Admins can assign the supported user roles and view security audit log
activity. Moderators can view the limited user directory but cannot change
roles. An administrator cannot demote the last usable administrator.

---

## 6. Authentication

Fully self-hosted — no Supabase Auth.

- **Argon2id** password hashing (m=64 MiB, t=3, p=4)
- **JWT (HS256)** sessions stored in PostgreSQL; `JWT_EXPIRY` defaults to 30 days and requests do not extend expiry
- **Email confirmation** required before first login
- **Password reset** via email link (1-hour token, single-use, revokes all sessions)
- **CSRF protection** on selected authenticated mutations; public auth and Web Vitals routes are exceptions
- **Rate limiting** on signin, signup, and reset endpoints

---

## 7. Admin Panel

Role-gated (`/admin/*`) — admin and moderator roles only.

- **User management** — administrators can change roles and suspend/restore
  accounts with an audited reason; moderators have a limited, read-only
  directory view
- **Resource management** — verify or remove uploaded materials
- **Lost & Found management** — view and moderate all posts
- **Feedback management** — review submissions and resolve open or in-progress
  feedback
- **Security Audit Log** — keyset pages of 200 rows, with server-side search and current-page severity/event filters. Admins see actor ID, email, IP, display name, and message; moderators receive display name and a stable pseudonymous account reference. Neither UI receives user-agent or metadata. The 90-day purge helper remains independently disabled. See [Security](SECURITY.md#security-audit-log).
- **Maintenance History** — admins view workflow outcomes in the default date-relative 30-day chart. Live summary cards and tables show each workflow's latest 10 runs; older or incomplete chart buckets remain unknown, and custom ranges use the existing paginated endpoint with a 10-page cap. Preview accounts get fictional date-relative activity without GitHub requests. Success, failure, skipped, and cancelled runs are distinct in summaries and chart data.
- **Staff action passwords** — administrators and moderators use a separate action password for privileged changes. Routine backups exclude these credentials, so active staff must re-enroll after a restore; see [staff action-password operations](security/staff-action-passwords.md).
- **Archived Items** — keyset pages of 100 entries from `lost_items_archive`, with server-side search and current-page status/archive-reason filters. Page size is a navigation boundary, not a total-record cap.

---

## 8. Automated Maintenance

Local cleanup is handled by the `cron` Docker Compose service:

- Clean up expired sessions (`auth.sessions`)
- Archive expired lost items to `lost_items_archive`
- Audit-log purge is a separately gated worker stage and remains disabled; see [SECURITY.md](SECURITY.md#security-audit-log).
- Run daily at 02:00 UTC by the Compose cron worker, which performs database archival and private-file cleanup.

Hosted workflow source at the reviewed revision configures backup for manual
dispatch only, cleanup at `03:47 UTC` subject to its schedule/cleanup gates,
and backup-freshness checks every 15 minutes subject to the schedule gate.
External scheduling is disabled by the tracked Worker default (`probe` mode).
These triggers and gates describe repository configuration, not proof that
hosted variables are enabled or that a production job ran; see
[disaster-recovery and scheduler evidence](DISASTER_RECOVERY.md).

---

## 9. Performance

- PostgreSQL indexes support common filters and ordering. The resource-list route uses escaped `ILIKE` substring predicates; the existing resource full-text GIN index is not used by that route.
- PostgreSQL reads are uncached; mutations invalidate Next.js tags for future/current tagged consumers
- **Next.js standalone output** for minimal Docker image size

---

## 10. Dark Mode

System-aware theme (light / dark / system) with manual toggle via the navigation bar.

---

## Related Documentation

- [Lost & Found](LOST_AND_FOUND.md) — detailed Lost & Found documentation
- [API Documentation](API_DOCUMENTATION.md) — all endpoints
- [Security Features](SECURITY.md) — security details
- [Staff action passwords](security/staff-action-passwords.md) — enrollment, recovery, and post-restore requirements

## Implementation map and state transitions

All API contracts, bodies and important failures are in the
[complete route reference](API_DOCUMENTATION.md#complete-implemented-route-inventory).
This map connects user interfaces to their server-side mechanisms. Frontend
validation improves feedback; handlers and PostgreSQL remain the authority.

| Workflow                                    | Entry point and application components                                                                                                      | Server implementation and persistence                                                                                                                               | Errors, verification and limits                                                                                                                                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registration and confirmation               | `app/auth/sign-up/page.tsx`, sign-up-success page, `components/auth/resend-confirmation-form.tsx`                                           | signup normalizes email, validates password/profile fields and creates auth/profile state; confirmation requires token and account password before session creation | Duplicate email/roll conflicts, mail/config failures and expired links are separate cases. Account creation, audit and mail do not all roll back together. Real signup-preservation and token-lifecycle tests verify bounded paths; mailbox access is not campus-affiliation proof. |
| Login, logout, recovery and password change | login/forgot-password/reset-password pages, `components/auth/auth-page-session-redirect.tsx`, `components/profile/change-password-form.tsx` | self-hosted auth hashes/verifies passwords, signs JWTs and persists digests; recovery/change revoke sessions transactionally                                        | Revoked/expired/suspended accounts denied by live checks. Session cookies have fixed expiry. Auth runtime/real PostgreSQL suites distinguish mocked and real jose/session paths.                                                                                                    |
| Dashboard and navigation                    | dashboard page, `components/dashboard/stats-cards.tsx`, `recent-activity.tsx`, `upcoming-deadlines.tsx`, `sidebar.tsx`                      | server aggregates authorized counts and scoped activity; client navigation/theme/quick actions display those results                                                | No additional background analytics service. Real page access/projection tests and browser dashboard flows verify selected views.                                                                                                                                                    |
| Resource discovery                          | resources page, `resource-filters.tsx`, `resource-list.tsx`, `components/pagination.tsx`                                                    | server count plus LEFT JOIN result with literal ILIKE and offset pagination; authenticated catalog includes unverified and uploader-null records                    | Debounced filter input resets pagination. Exact count and deep offsets have cost; synthetic measurements do not establish live catalog capacity.                                                                                                                                    |
| Upload and resource creation                | resources/upload page, storage client and form controls                                                                                     | upload returns temporary asset; create route locks owner/purpose/expiry, inserts resource and activates asset in one SQL transaction                                | File bytes precede metadata, so orphan risk remains. Validation limits and compensation differ from atomic DB attachment. Private-upload tests and file browser flows cover normal lifecycle/access, not every crash.                                                               |
| Resource detail, preview, download, reviews | `resource-detail.tsx`, `resource-preview.tsx`, `pdf-viewer.tsx`                                                                             | detail page reads uploader/ratings; view CTE deduplicates resource/session; preview/download stream private bytes; rating unique pair and trigger maintain average  | Own-resource reviews forbidden; missing uploader shows Past user. Downloads are not exactly-once transfers; preview supports PDF only. File/view/rating tests and browser resource flows cover these contracts.                                                                     |
| Personal assignments                        | assignments list/create pages, `assignment-list.tsx`, `assignment-filters.tsx`, `assignment-stats.tsx`                                      | session-derived user_id scopes page SELECT and CRUD; pending/in-progress/completed are validated status values                                                      | No cross-user assignment access; invalid dates/shapes rejected. Some lists remain unbounded, unlike admin keysets. Validation and assignment browser tests cover mutations/filtering.                                                                                               |
| Lost/found requests and conversations       | lost-and-found list/post/detail pages, `claim-form.tsx`, `claims-list.tsx`, `item-messages.tsx`, `item-conversation-context.tsx`            | item expiry, pending/approved/rejected claims and separately opened conversations; item-then-claim locks plus database triggers                                     | One claimant/item, one approved claim/item and two messages/requester; history access differs from write eligibility. [Lifecycle/concurrency](LOST_AND_FOUND.md) records exact transitions and experiments.                                                                       |
| Profile and avatar                          | profile page and `profile-form.tsx`                                                                                                         | strict profile PATCH, derived owner, roll uniqueness and temporary image activation/old-asset retirement transaction                                                | Current PATCH does not accept a bio field despite older feature prose. Image/state/roll conflicts leave intended SQL changes rolled back. Form-draft state is account-scoped and cleared by supported success/logout paths.                                                         |
| Feedback and resolution                     | feedback list/create pages, `feedback-form.tsx`, `feedback-list.tsx`, filters; staff feedback management                                    | student page SQL scopes submitter, staff sees queue; create validates fields; resolve only open/in-progress to resolved, resolved repeated idempotently             | Closed cannot reopen; resolution requires staff action credential. Audit is best-effort for feedback. Authorization/validation and browser feedback tests cover selected states.                                                                                                    |
| Moderation and account administration       | `/admin`, `admin-tabs.tsx`, per-domain management components, `staff-action-dialog.tsx`                                                     | live role gate, permitted SQL projection/search/keysets; privileged routes recheck role/action password; dedicated function serializes account changes              | Moderator cannot change account access. Self/last-usable-admin conflicts fail; suspension revokes sessions. [Security](SECURITY.md) and real account-action tests define boundaries.                                                                                                |
| Audit and archives                          | `security-audit-log.tsx`, `archived-items.tsx`                                                                                              | role-filtered keyset SELECTs; archive populated by cleanup; selected auth/staff audit writes                                                                        | Neither view is an immutable forensic ledger. DB grants permit broader trusted access, account deletion can cascade audit rows; retention purge remains gated.                                                                                                                      |
| Maintenance history                         | `maintenance-history.tsx`, `workflow-execution-timeline.tsx`; `lib/maintenance-history.ts` and timeline helpers                             | admin-only GitHub workflow-run reads, bounded pagination and explicit incomplete/unknown coverage                                                                   | External availability can fail. Preview charts are fictional, not production operational data. Component/lib/API/browser history tests exercise interpretation, not live freshness.                                                                                                 |
| Preview roles                               | landing `components/preview/preview-entry.tsx`, preview provider and `lib/preview/`                                                         | signed preview cookie selects fixed local fixtures; mutation boundaries are read-only                                                                               | No real account/DB state is created; preview admin data does not prove operational permissions. Role-preview, preview-session and mutation-boundary tests cover separation.                                                                                                         |
| Scheduled cleanup and recovery              | cron/backup targets, hosted workflows, external Worker                                                                                      | cleanup archives and drains eligible metadata; snapshot backup pairs database/file inventory and encrypted package; restore validates isolated targets              | [Cleanup](CLEANUP_POLICY.md), [storage](PRIVATE_OBJECT_STORAGE.md), [recovery](DISASTER_RECOVERY.md) distinguish source configuration, historical runtime and live unknowns.                                                                                                        |

Forms use explicit busy/error state, schema feedback, fetch status handling
and refresh/navigation after successful changes. `hooks/use-form-draft.ts`
stores supported drafts in account-scoped browser storage; passwords are not
restored as drafts. `components/error-boundary.tsx` handles rendering failures;
it cannot roll back completed server-side effects. No push-based messaging
transport is implemented: conversation UI refreshes/fetches current data rather
than providing a globally ordered real-time delivery guarantee. Reusable UI
primitive internals are not application-specific workflows.
