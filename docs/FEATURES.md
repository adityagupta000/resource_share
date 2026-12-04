# Features

> Overview of all features in CampusConnect

---

## 1. Study Resource Sharing

Students upload and share study materials: notes, past papers (PYQs), assignments, books.

**Capabilities:**

- Upload validated documents (max 50 MB) and images (max 10 MB) to private local storage
- Categorize by type (notes, PYQ, assignment, book) and tag by subject, semester, branch
- Full-text search (GIN index) across title, subject, and description
- Sort by date, download count, or average rating
- Peer reviews: authenticated users can rate another user's resource (1–5) with an optional comment; uploaders cannot rate their own resources
- One rating per user/resource; reviewers can update their own rating via PATCH
- Resources retained after uploader deletion remain rateable and display the uploader as "Past user"
- Automatic `average_rating` recalculation trigger on INSERT/UPDATE/DELETE
- PDF preview with custom viewer
- Admin verification for quality control
- Download tracking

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
  - 2-message limit per participant (DB trigger enforced)
  - Real-time message count display
  - Profile pictures and names in thread

---

## 4. Feedback System

Bug reports and feature requests from students and staff.

**Capabilities:**

- Submit feedback with title, description, category (bug / feature / general)
- Students see only their own submissions
- Admins see all feedback and can add admin notes
- Status tracking (open / in-review / resolved / closed)
- CSRF-protected submissions

---

## 5. Profile Management

User profiles with role-based access control.

**Roles:** student, moderator, admin

**Profile fields:** name, roll number, semester, branch, bio, avatar

Admins can promote/demote users and view security audit log activity.

---

## 6. Authentication

Fully self-hosted — no Supabase Auth.

- **Argon2id** password hashing (m=64 MiB, t=3, p=4)
- **JWT (HS256)** sessions stored in PostgreSQL; `JWT_EXPIRY` defaults to 30 days and requests do not extend expiry
- **Email confirmation** required before first login
- **Password reset** via email link (1-hour token, single-use, revokes all sessions)
- **CSRF protection** on all mutating endpoints
- **Rate limiting** on signin, signup, and reset endpoints

---

## 7. Admin Panel

Role-gated (`/admin/*`) — admin and moderator roles only.

- **User management** — view all accounts, change roles
- **Resource management** — verify or remove uploaded materials
- **Lost & Found management** — view and moderate all posts
- **Feedback management** — review submissions, add admin notes, change status
- **Security Audit Log** — view the last 200 auth/CSRF events from `security_audit_log`; filter by severity (low / medium / high / critical) and event type; search by IP, user, or message
- **Archived Items** — view the last 100 entries from `lost_items_archive`; filter by status and archive reason (expired / claimed & expired / manual)

---

## 8. Automated Maintenance

Handled by the `cron` Docker Compose service:

- Clean up expired sessions (`auth.sessions`)
- Archive expired lost items to `lost_items_archive`
- Delete old security audit log entries (90-day retention)
- Run daily at 02:00 UTC by the Compose cron worker, which performs both database archival and private-file cleanup.

---

## 9. Performance

- PostgreSQL full-text search indexes on resources and lost items
- PostgreSQL indexes support common filters, ownership lookups, and full-text search
- PostgreSQL reads are uncached; mutations invalidate Next.js tags for future/current tagged consumers
- **Next.js standalone output** for minimal Docker image size

---

## 10. Dark Mode

System-aware theme (light / dark / system) with manual toggle via the navigation bar.

---

## Related Documentation

- [Lost & Found](LOST_AND_FOUND.md) — detailed Lost & Found documentation
- [API Documentation](API_DOCUMENTATION.md) — all endpoints
- [Security Features](SECURITY_FEATURES.md) — security details
