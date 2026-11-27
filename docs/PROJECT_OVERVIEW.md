# Project Overview

CampusConnect is a self-hosted college platform for study resources,
assignments, lost and found, and student feedback.

## Platform

| Area | Technology or approach |
| --- | --- |
| Frontend and API | Next.js 16, React 19, TypeScript |
| Runtime | Node.js 22.13+ |
| Database | PostgreSQL 17 |
| Authentication | Self-hosted JWT sessions and Argon2id password hashing |
| Uploads | Private filesystem storage with authenticated file routes |
| Local orchestration | Docker Compose |

## Features

- Study resource uploads, search, preview, ratings, and moderation
- Personal assignment tracking
- Lost-and-found posts, claims, and messaging
- Feedback submission and administration
- User profiles and role-based access
- Local scheduled cleanup and on-demand paired database/upload backups

## Database schema

The database uses `auth` and `public` schemas.

| Table | Purpose |
| --- | --- |
| `auth.users` | Credentials and email confirmation tokens |
| `auth.sessions` | Active sessions and revocation state |
| `public.profiles` | User profiles and roles |
| `public.resources` | Study resource metadata |
| `public.assignments` | Personal assignment entries |
| `public.lost_items` | Lost-and-found posts |
| `public.claims` | Claims on lost items |
| `public.item_messages` | Lost-item conversation messages |
| `public.feedback` | User feedback |
| `public.ratings` | Resource ratings |
| `public.security_audit_log` | Authentication and CSRF events |
| `public.lost_items_archive` | Expired item archive |
| `public.file_assets` | Private-upload metadata and lifecycle state |

## Security

- Server-side session checks support token revocation.
- Mutating requests use CSRF protection.
- API inputs are validated with Zod.
- Database access uses parameterized PostgreSQL queries and row-level policies.
- Private uploads are served by authenticated routes with private cache headers.

## Local Compose services

The canonical [`compose.yaml`](../compose.yaml) defines the app, PostgreSQL,
cleanup worker, backup worker, and Mailpit. The local stack binds app and
Mailpit ports to loopback by default.

## Related documentation

- [Getting Started](GETTING_STARTED.md)
- [Architecture](ARCHITECTURE.md)
- [Features](FEATURES.md)
- [Security](SECURITY.md)
- [API Documentation](API_DOCUMENTATION.md)
- [Docker Guide](DOCKER_GUIDE.md)
- [Testing](TESTING_FRAMEWORK.md)
