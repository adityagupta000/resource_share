# API Reference & Documentation

Complete API endpoint reference, authentication, and rate limiting guide.

## Table of Contents

1. [Overview](#overview)
2. [Authentication](#authentication)
3. [Rate Limiting](#rate-limiting)
4. [Resources API](#resources-api)
5. [Assignments API](#assignments-api)
6. [Lost & Found API](#lost--found-api)
7. [Feedback API](#feedback-api)
8. [Status Codes](#status-codes)
9. [Error Handling](#error-handling)

---

## Overview

CampusConnect provides 25+ RESTful API endpoints for resource management.

**Base URL:** `http://localhost:3000/api`

**Authentication:** JWT token in HTTP-only cookie (automatic)

**Response Format:** JSON

**Content-Type:** application/json

---

## Authentication

### Login

**Endpoint:** `POST /auth/login`

```bash
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "password": "Password123!"
  }'
```

**Response:**

```json
{
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "user_metadata": {
      "name": "User Name"
    }
  },
  "session": {
    "access_token": "eyJhbGc...",
    "refresh_token": "eyJhbGc..."
  }
}
```

### Signup

**Endpoint:** `POST /auth/signup`

```bash
curl -X POST http://localhost:3000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{
    "email": "newuser@example.com",
    "password": "SecurePassword123!",
    "name": "New User",
    "roll_number": "CSE001",
    "semester": 3,
    "branch": "CSE"
  }'
```

**Response:**

```json
{
  "user": { "id": "uuid", "email": "newuser@example.com" },
  "session": { "access_token": "...", "refresh_token": "..." }
}
```

### Logout

**Endpoint:** `POST /auth/logout`

```bash
curl -X POST http://localhost:3000/api/auth/logout
```

### Get Current User

**Endpoint:** `GET /auth/me`

```bash
curl http://localhost:3000/api/auth/me
```

**Response:**

```json
{
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "user_metadata": { "name": "User Name" }
  }
}
```

### Password Reset

**Endpoint:** `POST /auth/reset-password`

```bash
curl -X POST http://localhost:3000/api/auth/reset-password \
  -H "Content-Type: application/json" \
  -d '{"email": "user@example.com"}'
```

---

## Rate Limiting

### Limits by Endpoint Type

| Endpoint Type   | Limit        | Window     |
| --------------- | ------------ | ---------- |
| General API     | 100 requests | 1 minute   |
| Authentication  | 5 requests   | 15 minutes |
| Resource Upload | 10 requests  | 1 minute   |
| Feedback        | 20 requests  | 1 hour     |

### Rate Limit Headers

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1672531200
```

### Rate Limit Exceeded

**Status Code:** 429 Too Many Requests

```json
{
  "error": "Rate limit exceeded",
  "message": "Too many requests. Try again in 60 seconds.",
  "retryAfter": 60
}
```

---

## Resources API

### List Resources

**Endpoint:** `GET /api/resources`

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| category | string | Filter by: notes, pyq, assignment, books |
| semester | number | Filter by semester (1-8) |
| branch | string | Filter by branch |
| search | string | Full-text search |
| sort | string | Sort by: date, downloads, rating |
| page | number | Page number (default: 1) |
| limit | number | Results per page (default: 10, max: 100) |

**Example:**

```bash
curl "http://localhost:3000/api/resources?category=notes&semester=3&sort=date"
```

**Response:**

```json
{
  "data": [
    {
      "id": "uuid",
      "title": "Advanced React",
      "description": "React 19 concepts",
      "category": "notes",
      "semester": 3,
      "branch": "CSE",
      "file_url": "https://storage.url/file.pdf",
      "file_size": 1024000,
      "average_rating": 4.5,
      "downloads": 150,
      "verified": true,
      "uploaded_by": "uuid",
      "created_at": "2024-01-15T10:30:00Z"
    }
  ],
  "total": 245,
  "page": 1,
  "limit": 10
}
```

### Get Single Resource

**Endpoint:** `GET /api/resources/:id`

```bash
curl http://localhost:3000/api/resources/resource-uuid
```

**Response:**

```json
{
  "id": "uuid",
  "title": "Advanced React",
  "description": "...",
  "category": "notes",
  "average_rating": 4.5,
  "ratings": [
    {
      "user_id": "uuid",
      "rating": 5,
      "review": "Excellent resource!"
    }
  ]
}
```

### Create Resource

**Endpoint:** `POST /api/resources`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "title": "React Best Practices",
  "description": "Comprehensive guide to React",
  "category": "notes",
  "subject": "React",
  "semester": 3,
  "branch": "CSE",
  "file_url": "https://storage.url/file.pdf",
  "tags": ["react", "javascript"]
}
```

**Response:** 201 Created

```json
{
  "id": "new-uuid",
  "title": "React Best Practices",
  "created_at": "2024-01-15T10:30:00Z"
}
```

### Update Resource

**Endpoint:** `PUT /api/resources/:id`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "title": "Updated Title",
  "description": "Updated description"
}
```

**Response:** 200 OK

```json
{
  "id": "uuid",
  "title": "Updated Title",
  "updated_at": "2024-01-15T11:30:00Z"
}
```

### Delete Resource

**Endpoint:** `DELETE /api/resources/:id`

**Headers:** `X-CSRF-Token: <token>`

**Response:** 204 No Content

### Rate Resource

**Endpoint:** `POST /api/resources/:id/rate`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "rating": 5,
  "review": "Excellent resource! Very helpful."
}
```

**Response:** 201 Created

```json
{
  "id": "rating-uuid",
  "rating": 5,
  "average_rating": 4.5
}
```

### Download Resource

**Endpoint:** `POST /api/resources/:id/download`

**Headers:** `X-CSRF-Token: <token>`

**Response:** 200 OK

```json
{
  "download_url": "https://storage.url/signed-download-url",
  "expires_in": 3600
}
```

---

## Assignments API

### List Assignments

**Endpoint:** `GET /api/assignments`

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| status | string | pending, in-progress, completed |
| priority | string | low, medium, high |
| sort | string | date, priority |

**Example:**

```bash
curl "http://localhost:3000/api/assignments?status=pending&sort=date"
```

**Response:**

```json
{
  "data": [
    {
      "id": "uuid",
      "title": "Database Design Project",
      "description": "Design a normalized database",
      "due_date": "2024-02-15",
      "priority": "high",
      "status": "in-progress",
      "subject": "Database Systems",
      "created_at": "2024-01-10T10:00:00Z"
    }
  ],
  "total": 12,
  "page": 1
}
```

### Get Single Assignment

**Endpoint:** `GET /api/assignments/:id`

```bash
curl http://localhost:3000/api/assignments/assignment-uuid
```

### Create Assignment

**Endpoint:** `POST /api/assignments`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "title": "Complete Project",
  "description": "Full-stack web application",
  "due_date": "2024-02-20",
  "priority": "high",
  "subject": "Web Development"
}
```

**Response:** 201 Created

### Update Assignment

**Endpoint:** `PUT /api/assignments/:id`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "status": "completed",
  "title": "Updated title"
}
```

**Response:** 200 OK

### Delete Assignment

**Endpoint:** `DELETE /api/assignments/:id`

**Headers:** `X-CSRF-Token: <token>`

**Response:** 204 No Content

---

## Lost & Found API

### List Lost Items

**Endpoint:** `GET /api/lost-items`

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| status | string | lost, found, claimed |
| search | string | Search by name |
| location | string | Filter by location |

**Response:**

```json
{
  "data": [
    {
      "id": "uuid",
      "item_name": "Gold Watch",
      "description": "Rolex watch, gold band",
      "location": "Library, 2nd Floor",
      "status": "lost",
      "image_url": "https://storage.url/image.jpg",
      "reward_offered": true,
      "reward_amount": 5000,
      "posted_date": "2024-01-12T10:00:00Z",
      "user_id": "uuid"
    }
  ]
}
```

### Get Lost Item Details

**Endpoint:** `GET /api/lost-items/:id`

```bash
curl http://localhost:3000/api/lost-items/item-uuid
```

### Create Lost Item Post

**Endpoint:** `POST /api/lost-items`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "item_name": "Blue Backpack",
  "description": "North Face backpack with laptop",
  "location": "Cafeteria",
  "image_url": "https://storage.url/image.jpg",
  "reward_offered": true,
  "reward_amount": 2000
}
```

**Response:** 201 Created

### Submit Claim

**Endpoint:** `POST /api/claims`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "item_id": "item-uuid",
  "message": "I found it in the lost and found office"
}
```

**Response:** 201 Created

### Get Item Claims

**Endpoint:** `GET /api/lost-items/:id/claims`

```bash
curl http://localhost:3000/api/lost-items/item-uuid/claims
```

### Approve Claim

**Endpoint:** `PUT /api/claims/:id`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "claim_status": "approved"
}
```

**Response:** 200 OK

### Send Message

**Endpoint:** `POST /api/lost-items/:id/messages`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "message": "Can you provide more details?"
}
```

**Response:** 201 Created

---

## Feedback API

### Submit Feedback

**Endpoint:** `POST /api/feedback`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "type": "bug",
  "title": "Search not working",
  "description": "Search for resources fails with 500 error",
  "priority": "high"
}
```

**Response:** 201 Created

```json
{
  "id": "feedback-uuid",
  "status": "open",
  "created_at": "2024-01-15T10:00:00Z"
}
```

### List Feedback

**Endpoint:** `GET /api/feedback`

**Query Parameters:**
| Parameter | Type | Description |
|-----------|------|-------------|
| status | string | open, in-progress, resolved, closed |
| type | string | bug, feature, report, other |
| priority | string | low, medium, high, critical |

**Response:**

```json
{
  "data": [
    {
      "id": "uuid",
      "type": "feature",
      "title": "Dark mode",
      "description": "Add dark theme support",
      "priority": "medium",
      "status": "open",
      "created_at": "2024-01-10T10:00:00Z"
    }
  ],
  "total": 45
}
```

### Get Single Feedback

**Endpoint:** `GET /api/feedback/:id`

### Update Feedback (Admin)

**Endpoint:** `PUT /api/feedback/:id`

**Headers:** `X-CSRF-Token: <token>`

**Body:**

```json
{
  "status": "in-progress",
  "admin_notes": "We're working on this"
}
```

---

## Status Codes

| Code | Meaning      | Example                     |
| ---- | ------------ | --------------------------- |
| 200  | OK           | Successful GET, PUT, DELETE |
| 201  | Created      | Successful POST             |
| 204  | No Content   | Successful DELETE           |
| 400  | Bad Request  | Invalid input               |
| 401  | Unauthorized | Not logged in               |
| 403  | Forbidden    | No permission               |
| 404  | Not Found    | Resource doesn't exist      |
| 409  | Conflict     | Resource already exists     |
| 429  | Rate Limited | Too many requests           |
| 500  | Server Error | Unexpected error            |

---

## Error Handling

### Error Response Format

```json
{
  "error": "error_code",
  "message": "Human-readable message",
  "details": {
    "field": "Specific field error"
  }
}
```

### Common Errors

**400 Bad Request:**

```json
{
  "error": "validation_error",
  "message": "Invalid input",
  "details": {
    "title": "Title is required",
    "semester": "Must be between 1 and 8"
  }
}
```

**401 Unauthorized:**

```json
{
  "error": "unauthorized",
  "message": "You must be logged in to perform this action"
}
```

**403 Forbidden:**

```json
{
  "error": "permission_denied",
  "message": "You don't have permission to modify this resource"
}
```

**404 Not Found:**

```json
{
  "error": "not_found",
  "message": "Resource not found"
}
```

**429 Too Many Requests:**

```json
{
  "error": "rate_limited",
  "message": "Too many requests. Try again in 60 seconds.",
  "retryAfter": 60
}
```

---

## Related Documentation

- [README.md](README.md) - Quick start
- [PROJECT.md](PROJECT.md) - Platform documentation
- [TESTING.md](TESTING.md) - Testing guide
- [DOCKER.md](DOCKER.md) - Docker setup
- [DEVELOPMENT.md](DEVELOPMENT.md) - Development setup

---

**Last Updated:** February 3, 2026  
**Version:** 1.0.0
