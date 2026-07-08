# API Documentation

> Complete RESTful API reference for CampusConnect - 25+ endpoints with authentication and rate limiting

## API Overview

**Base URL:** `http://localhost:3000/api` (Development)  
**Production URL:** `https://your domain.com/api`

**Protocol:** HTTP/HTTPS  
**Authentication:** JWT tokens (HTTP-only cookies)  
**Response Format:** JSON  
**Content-Type:** `application/json`

**Total Endpoints:** 25+  
**API Version:** 2.0.0  
**Last Updated:** February 19, 2026

---

## Authentication

All state-changing operations require authentication via JWT tokens stored in HTTP-only cookies.

### Sign Up

Create a new user account and profile.

**Endpoint:** `POST /api/auth/signup`

**Request Body:**

```json
{
  "email": "student@example.com",
  "password": "SecurePassword123!",
  "name": "John Doe",
  "roll_number": "CSE2024001",
  "semester": 3,
  "branch": "CSE"
}
```

**Response:** 201 Created

```json
{
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "student@example.com",
    "user_metadata": {
      "name": "John Doe"
    }
  },
  "session": {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "expires_in": 3600
  }
}
```

### Login

Authenticate existing user.

**Endpoint:** `POST /api/auth/login`

**Request Body:**

```json
{
  "email": "student@example.com",
  "password": "SecurePassword123!"
}
```

**Response:** 200 OK

```json
{
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "student@example.com"
  },
  "session": {
    "access_token": "...",
    "refresh_token": "...",
    "expires_in": 3600
  }
}
```

### Logout

Terminate user session.

**Endpoint:** `POST /api/auth/logout`

**Headers:** `X-CSRF-Token: <token>`

**Response:** 200 OK

```json
{
  "message": "Logged out successfully"
}
```

### Get Current User

Retrieve authenticated user details.

**Endpoint:** `GET /api/auth/me`

**Response:** 200 OK

```json
{
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "email": "student@example.com",
    "user_metadata": {
      "name": "John Doe",
      "roll_number": "CSE2024001",
      "semester": 3,
      "branch": "CSE"
    }
  }
}
```

### Password Reset

Request password reset email.

**Endpoint:** `POST /api/auth/reset-password`

**Request Body:**

```json
{
  "email": "student@example.com"
}
```

**Response:** 200 OK

```json
{
  "message": "Password reset email sent"
}
```

**Email Contains:**

- Reset link: `http://localhost:3000/api/auth/reset-password/confirm?token=<token>`
- Token expires in 1 hour
- Link redirects to reset password form

### Confirm Password Reset

Complete password reset with token from email.

**Endpoint:** `GET /api/auth/reset-password/confirm?token=<token>`

**Description:** Redirects to password reset form with token

**Frontend Form:** `POST /api/auth/reset-password/confirm`

**Request Body:**

```json
{
  "token": "380796ab26a7270e3e10142cec4675b194451d5fecf09bacbea1b48f17e5e232",
  "password": "NewSecurePass123!"
}
```

**Validation:**

- Token must be valid and not expired
- Password must meet requirements (8+ chars, uppercase, number, special char)

**Response:** 200 OK

```json
{
  "success": true,
  "message": "Password reset successful. You can now sign in with your new password."
}
```

**Features:**

- Uses APP_URL environment variable for proper redirects
- Token validation on client-side before form display
- No session check required (works via token only)
- Automatic redirect to login after 3 seconds

---

## Rate Limiting

All endpoints are rate-limited to prevent abuse.

### Rate Limit Configuration

| Endpoint Type       | Limit        | Window     | Identifier |
| ------------------- | ------------ | ---------- | ---------- |
| General API         | 100 requests | 1 minute   | IP address |
| Authentication      | 5 requests   | 15 minutes | IP address |
| Resource Upload     | 10 requests  | 1 minute   | User ID    |
| Feedback Submission | 20 requests  | 1 hour     | User ID    |

### Rate Limit Headers

Every response includes rate limit information:

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1672531200
```

### Rate Limit Exceeded Response

**Status:**429 Too Many Requests

```json
{
  "error": "rate_limit_exceeded",
  "message": "Too many requests. Try again in 60 seconds.",
  "retryAfter": 60
}
```

---

## Resources API

Manage study materials (notes, past papers, assignments, books).

### List Resources

Retrieve paginated list of resources with filtering.

**Endpoint:** `GET /api/resources`

**Query Parameters:**

| Parameter  | Type   | Description                              | Example          |
| ---------- | ------ | ---------------------------------------- | ---------------- |
| `category` | string | Filter: notes, pyq, assignment, books    | `category=notes` |
| `semester` | number | Filter by semester (1-8)                 | `semester=3`     |
| `branch`   | string | Filter by branch (CSE, ECE, ME, etc.)    | `branch=CSE`     |
| `search`   | string | Full-text search in title/description    | `search=react`   |
| `sort`     | string | Sort by: date, downloads, rating         | `sort=downloads` |
| `page`     | number | Page number (default: 1)                 | `page=2`         |
| `limit`    | number | Results per page (default: 10, max: 100) | `limit=20`       |

**Example Request:**

```bash
curl "http://localhost:3000/api/resources?category=notes&semester=3&branch=CSE&sort=rating&page=1&limit=10"
```

**Response:** 200 OK

```json
{
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "title": "Advanced React Patterns",
      "description": "Comprehensive guide to React 19 hooks and patterns",
      "category": "notes",
      "semester": 3,
      "branch": "CSE",
      "subject": "Web Development",
      "file_url": "https://storage.supabase.co/bucket/resource.pdf",
      "file_size": 2048000,
      "average_rating": 4.5,
      "downloads": 156,
      "view_count": 320,
      "verified": true,
      "uploaded_by": "user-uuid",
      "created_at": "2024-01-15T10:30:00Z",
      "updated_at": "2024-01-15T10:30:00Z"
    }
  ],
  "pagination": {
    "total": 245,
    "page": 1,
    "limit": 10,
    "totalPages": 25
  }
}
```

### Get Single Resource

Retrieve detailed information about specific resource.

**Endpoint:** `GET /api/resources/:id`

**Response:** 200 OK

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "title": "Advanced React Patterns",
  "description": "...",
  "category": "notes",
  "average_rating": 4.5,
  "ratings": [
    {
      "id": "rating-uuid",
      "user_id": "user-uuid",
      "rating": 5,
      "review": "Excellent resource! Very helpful.",
      "created_at": "2024-01-16T10:00:00Z"
    }
  ],
  "uploaded_by_profile": {
    "name": "Jane Doe",
    "semester": 3,
    "branch": "CSE"
  }
}
```

### Create Resource

Upload new study material.

**Endpoint:** `POST /api/resources`

**Headers:**

- `X-CSRF-Token: <token>` (required)
- `Content-Type: application/json`

**Request Body:**

```json
{
  "title": "React Best Practices 2026",
  "description": "Comprehensive guide covering React 19 features",
  "category": "notes",
  "subject": "Web Development",
  "semester": 3,
  "branch": "CSE",
  "file_url": "https://storage.supabase.co/bucket/file.pdf",
  "tags": ["react", "javascript", "hooks"]
}
```

**Validation:**

- Title: 3-200 characters
- Category: notes | pyq | assignment | books
- Semester: 1-8
- Branch: Valid branch code
- File URL: Valid HTTPS URL

**Response:** 201 Created

```json
{
  "id": "new-resource-uuid",
  "title": "React Best Practices 2026",
  "created_at": "2024-01-19T10:30:00Z"
}
```

### Update Resource

Modify existing resource (owner or admin only).

**Endpoint:** `PUT /api/resources/:id`

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

```json
{
  "title": "Updated Title",
  "description": "Updated description",
  "verified": true
}
```

**Authorization:** User must be resource owner OR admin

**Response:** 200 OK

### Delete Resource

Remove resource (owner or admin only).

**Endpoint:** `DELETE /api/resources/:id`

**Headers:** `X-CSRF-Token: <token>`

**Response:** 204 No Content

### Rate Resource

Submit or update rating for a resource.

**Endpoint:** `POST /api/resources/:id/ratings` (new rating)  
**Endpoint:** `PATCH /api/resources/:id/ratings` (update existing)

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

```json
{
  "rating": 5,
  "comment": "Excellent resource! Covered all topics thoroughly.",
  "ratingId": "existing-rating-id" // For PATCH only
}
```

**Validation:**

- Rating: 1-5 (integer, required)
- Comment: Optional, max 500 characters
- One rating per user per resource (enforced by database)
- RatingId required for PATCH requests

**Response:** 200 OK

```json
{
  "success": true,
  "rating": {
    "id": "rating-uuid",
    "rating": 5,
    "comment": "Excellent resource!",
    "created_at": "2026-07-02T10:30:00Z"
  },
  "average_rating": 4.65
}
```

**Features:**

- CSRF protection required
- Toast notifications on success/error
- Average rating recalculated automatically
- Cache revalidation triggered

### Download Resource

Get signed download URL with view count increment.

**Endpoint:** `POST /api/resources/:id/download`

**Headers:** `X-CSRF-Token: <token>`

**Response:** 200 OK

```json
{
  "download_url": "https://storage.supabase.co/bucket/signed-url?token=...",
  "expires_in": 3600,
  "file_name": "advanced-react-patterns.pdf",
  "file_size": 2048000
}
```

---

## Assignments API

Personal task and assignment tracker.

### List Assignments

Get user's assignments with filtering.

**Endpoint:** `GET /api/assignments`

**Query Parameters:**

| Parameter  | Type   | Description                     |
| ---------- | ------ | ------------------------------- |
| `status`   | string | pending, in-progress, completed |
| `priority` | string | low, medium, high               |
| `sort`     | string | date, priority                  |
| `page`     | number | Page number                     |
| `limit`    | number | Results per page                |

**Response:** 200 OK

```json
{
  "data": [
    {
      "id": "assignment-uuid",
      "title": "Database Design Project",
      "description": "Design a normalized database schema",
      "due_date": "2026-02-20",
      "priority": "high",
      "status": "in-progress",
      "subject": "Database Systems",
      "created_at": "2026-01-10T10:00:00Z"
    }
  ],
  "pagination": {
    "total": 12,
    "page": 1,
    "limit": 10
  }
}
```

### Get Single Assignment

**Endpoint:** `GET /api/assignments/:id`

**Response:** 200 OK

### Create Assignment

**Endpoint:** `POST /api/assignments`

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

```json
{
  "title": "Complete Project Proposal",
  "description": "Write and submit final year project proposal",
  "due_date": "2026-02-25",
  "priority": "high",
  "subject": "Final Year Project"
}
```

**Response:** 201 Created

### Update Assignment

**Endpoint:** `PUT /api/assignments/:id`

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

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

Manage lost and found items with claims and messaging.

### List Lost Items

**Endpoint:** `GET /api/lost-items`

**Query Parameters:**

| Parameter  | Type   | Description                  |
| ---------- | ------ | ---------------------------- |
| `status`   | string | lost, found, claimed         |
| `search`   | string | Search item name/description |
| `location` | string | Filter by location           |

**Response:** 200 OK

```json
{
  "data": [
    {
      "id": "item-uuid",
      "item_name": "Blue Backpack",
      "description": "North Face backpack with laptop compartment",
      "location": "Cafeteria, 2nd Floor",
      "status": "lost",
      "image_url": "https://storage.url/image.jpg",
      "reward_offered": true,
      "reward_amount": 2000,
      "posted_date": "2026-01-12T10:00:00Z",
      "user_id": "user-uuid"
    }
  ]
}
```

### Get Lost Item Details

**Endpoint:** `GET /api/lost-items/:id`

**Response:** 200 OK (includes claims and messages)

### Create Lost Item Post

**Endpoint:** `POST /api/lost-items`

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

```json
{
  "item_name": "Gold Watch",
  "description": "Rolex watch with gold band",
  "location": "Library, 3rd Floor",
  "image_url": "https://storage.url/image.jpg",
  "reward_offered": true,
  "reward_amount": 5000
}
```

**Response:** 201 Created

### Submit Claim

**Endpoint:** `POST /api/claims`

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

```json
{
  "item_id": "item-uuid",
  "message": "I found it in the lost and found office"
}
```

**Response:** 201 Created

### Get Item Claims

**Endpoint:** `GET /api/lost-items/:id/claims`

**Authorization:** Item owner only

**Response:** 200 OK

### Approve/Reject Claim

**Endpoint:** `PUT /api/claims/:id`

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

```json
{
  "claim_status": "approved"
}
```

**Enum:** `pending | approved | rejected`

**Response:** 200 OK

### Send Direct Message

**Endpoint:** `POST /api/lost-items/:id/messages`

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

```json
{
  "message": "Can you provide more details about the item?"
}
```

**Response:** 201 Created

---

## Feedback API

Bug reports and feature requests.

### Submit Feedback

**Endpoint:** `POST /api/feedback`

**Headers:** `X-CSRF-Token: <token>`

**Request Body:**

```json
{
  "type": "bug",
  "title": "Search functionality not working",
  "description": "Search returns 500 error when filtering by semester",
  "priority": "high"
}
```

**Validation:**

- Type: bug | feature | report | other
- Priority: low | medium | high | critical
- Title: 5-200 characters
- Description: 10-2000 characters

**Response:** 201 Created

### List Feedback

**Endpoint:** `GET /api/feedback`

**Query Parameters:**

| Parameter  | Type   | Description                         |
| ---------- | ------ | ----------------------------------- |
| `status`   | string | open, in-progress, resolved, closed |
| `type`     | string | bug, feature, report, other         |
| `priority` | string | low, medium, high, critical         |

**Response:** 200 OK

### Get Single Feedback

**Endpoint:** `GET /api/feedback/:id`

**Response:** 200 OK

### Update Feedback Status (Admin Only)

**Endpoint:** `PUT /api/feedback/:id`

**Headers:** `X-CSRF-Token: <token>`

**Authorization:** Admin or Moderator role required

**Request Body:**

```json
{
  "status": "in-progress",
  "admin_notes": "We're investigating this issue"
}
```

**Response:** 200 OK

---

## Error Responses

### Standard Error Format

```json
{
  "error": "error_code",
  "message": "Human-readable error message",
  "details": {
    "field_name": "Specific field error"
  }
}
```

### HTTP Status Codes

| Code | Name                  | Description                    |
| ---- | --------------------- | ------------------------------ |
| 200  | OK                    | Successful GET, PUT            |
| 201  | Created               | Successful POST                |
| 204  | No Content            | Successful DELETE              |
| 400  | Bad Request           | Invalid input/validation error |
| 401  | Unauthorized          | Not authenticated              |
| 403  | Forbidden             | No permission for resource     |
| 404  | Not Found             | Resource doesn't exist         |
| 409  | Conflict              | Resource already exists        |
| 429  | Too Many Requests     | Rate limit exceeded            |
| 500  | Internal Server Error | Unexpected server error        |

### Example Error Responses

**400 Validation Error:**

```json
{
  "error": "validation_error",
  "message": "Invalid input data",
  "details": {
    "title": "Title must be between 3 and 200 characters",
    "semester": "Semester must be between 1 and 8"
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

---

## CSRF Protection

All state-changing operations (POST, PUT, DELETE) require CSRF tokens.

### Getting CSRF Token

Tokens are automatically set in cookies after login:

- `csrf_token` (HTTP-only) - Server validation
- `csrf_token_value` (readable) - Client sends in header

### Using CSRF Token

**Include in request headers:**

```bash
curl -X POST http://localhost:3000/api/resources \
  -H "X-CSRF-Token: <token-from-csrf_token_value-cookie>" \
  -H "Content-Type: application/json" \
  -d '{"title": "..."}'
```

**CSRF Error Response:**

```json
{
  "error": "csrf_token_mismatch",
  "message": "Invalid or missing CSRF token"
}
```

---

## SDK Examples

### JavaScript/TypeScript

```typescript
// Fetch resources with filtering
const response = await fetch("/api/resources?category=notes&semester=3", {
  method: "GET",
  credentials: "include", // Include cookies
});

const { data } = await response.json();
```

```typescript
// Create resource with CSRF token
const csrfToken = document.cookie
  .split("; ")
  .find((row) => row.startsWith("csrf_token_value="))
  ?.split("=")[1];

const response = await fetch("/api/resources", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-CSRF-Token": csrfToken,
  },
  credentials: "include",
  body: JSON.stringify({
    title: "Advanced JavaScript",
    category: "notes",
    semester: 3,
    branch: "CSE",
    file_url: "https://...",
  }),
});
```

### Python

```python
import requests

# Login
response = requests.post(
    "http://localhost:3000/api/auth/login",
    json={"email": "user@example.com", "password": "password"}
)

session = requests.Session()

# Get resources
resources = session.get(
    "http://localhost:3000/api/resources",
    params={"category": "notes", "semester": 3}
).json()
```

---

## Postman Collection

Import the Postman collection for easy API testing:

**Collection includes:**

- All 25+ endpoints
- Pre-configured environment variables
- Automatic CSRF token handling
- Example requests and responses
- Test scripts for validation

[Download Postman Collection](#) (Future: Provide download link)

---

## Related Documentation

- [Project Overview](PROJECT_OVERVIEW.md) - Platform features
- [Architecture](ARCHITECTURE.md) - System design
- [Security Features](SECURITY_FEATURES.md) - Security implementation
- [Testing Framework](TESTING_FRAMEWORK.md) - API testing
- [Getting Started](GETTING_STARTED.md) - Setup guide

---

**Last Updated:** February 19, 2026  
**API Version:** 2.0.0  
**Total Endpoints:** 25+
