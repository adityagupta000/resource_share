# Project Overview

> Self-hosted college resource management platform

## What is CampusConnect?

CampusConnect is a production-ready, on-premises platform for educational institutions. It centralises study material sharing, assignment tracking, lost & found, and student feedback — all in one self-hosted Docker deployment with no cloud auth dependencies.

---

## Key Metrics

| Metric                         | Value                          |
| ------------------------------ | ------------------------------ |
| Active database tables         | 12                             |
| API endpoints                  | 25+                            |
| Database indexes               | 55 (including 5 GIN full-text) |
| RLS policies                   | 31                             |
| Triggers                       | 14                             |
| Search performance improvement | ~87% (GIN vs sequential scan)  |
| Docker image size              | ~150–200 MB                    |

---

## Core Features

| Feature                | Description                                                  |
| ---------------------- | ------------------------------------------------------------ |
| **Resource Sharing**   | Upload and browse study materials (PDFs, notes, PYQs, books) |
| **Assignment Tracker** | Personal task management with priority and due dates         |
| **Lost & Found**       | Post/claim items with messaging, automatic 7-day expiry      |
| **Feedback System**    | Bug reports and feature requests with admin review           |
| **Profile Management** | User profiles, roles (student/moderator/admin), avatar       |
| **Resource Ratings**   | 1–5 star ratings with automatic average recalculation        |
| **Admin Panel**        | Resource verification, user management, feedback review      |
| **Dark Mode**          | System-aware theme with manual toggle                        |

---

## Technology Stack

| Layer            | Technology                                                       |
| ---------------- | ---------------------------------------------------------------- |
| Frontend         | Next.js 16, React 18.2.0, TypeScript, Tailwind CSS v4, shadcn/ui |
| Backend          | Next.js API Routes, Node.js 22                                   |
| Database         | PostgreSQL 17 (self-hosted in Docker)                            |
| Auth             | Self-hosted JWT (HS256) + Argon2id hashing — no Supabase Auth    |
| File Storage     | Supabase Storage (uploads only)                                  |
| Containerization | Docker + Docker Compose (4 services)                             |

---

## Database Schema (12 Active Tables)

| Table                       | Purpose                                        |
| --------------------------- | ---------------------------------------------- |
| `auth.users`                | Credentials, email confirmation tokens         |
| `auth.sessions`             | Active JWT sessions with 30-day sliding window |
| `public.profiles`           | User profiles and roles                        |
| `public.resources`          | Study material metadata                        |
| `public.assignments`        | Personal assignment entries                    |
| `public.lost_items`         | Lost & found posts                             |
| `public.claims`             | Claims submitted on lost items                 |
| `public.item_messages`      | Messages per lost item thread                  |
| `public.feedback`           | User feedback submissions                      |
| `public.ratings`            | Resource star ratings                          |
| `public.security_audit_log` | Auth and CSRF event log (write-only)           |
| `public.lost_items_archive` | Expired item archive (write-only)              |

`auth.refresh_tokens` was dropped — it was never used by the application.

---

## Security Summary

- **Argon2id** password hashing (m=64 MiB, t=3, p=4) — memory-hard, OWASP-recommended
- **JWT sessions** stored server-side — logout is real (row deletion)
- **CSRF double-submit cookie** on all mutating endpoints
- **Rate limiting** on auth endpoints
- **PostgreSQL RLS** — 31 policies across 8 tables
- **Input validation** with Zod on all API routes
- **Security audit log** for all auth events

---

## Docker Services

| Container              | Purpose                               |
| ---------------------- | ------------------------------------- |
| `campusconnect-db`     | PostgreSQL 17                         |
| `campusconnect-app`    | Next.js web application               |
| `campus_cron`          | Automated cleanup scheduler           |
| `campusconnect-backup` | Daily `pg_dump` with 30-day retention |

---

## Related Documentation

- [Getting Started](GETTING_STARTED.md) — installation guide
- [Architecture](ARCHITECTURE.md) — system design
- [Features](FEATURES.md) — feature details
- [Security](SECURITY.md) — security implementation
- [API Documentation](API_DOCUMENTATION.md) — all endpoints
- [Deployment Guide](../README_DEPLOYMENT.md) — production deployment
