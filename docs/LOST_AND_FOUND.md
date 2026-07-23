# Lost & Found System

## Overview

The Lost & Found system allows users to post, claim, and message about lost or found campus items. It includes automatic expiry, claim lifecycle management, and direct messaging with enforced limits.

---

## Lifecycle

```text
Item posted (lost or found)
  ↓ 7-day expiry timer starts (set_lost_item_expiry trigger)
  ↓
Claim submitted by another user
  ↓ 24-hour expiry countdown starts after claim
  ↓
Owner reviews claim (approve / reject)
  ↓
Cron service runs daily cleanup (2 AM)
  ↓ Expired items moved to lost_items_archive
```

---

## Features

### Item Posting

- Title, description, category (electronics, documents, accessories, etc.)
- Location details and optional reward amount
- Image upload (stored in Supabase Storage)
- Status: `lost` or `found`
- Automatic `expires_at` set on INSERT (7-day trigger: `set_lost_item_expiry`)

### Context-Aware Claim Form

The claim UI adapts based on item status:

| Item status | Form header         | Description                                                                | Button               |
| ----------- | ------------------- | -------------------------------------------------------------------------- | -------------------- |
| `lost`      | "Have Information?" | "If you've seen or found this item, provide information to help the owner" | "Submit Information" |
| `found`     | "Claim This Item"   | "If this is your item, provide details about it to claim"                  | "Submit Claim"       |

**Constraints:**

- One claim per user per item (`check_existing_claim_trigger`)
- Owners cannot claim their own items
- Claim status: `pending` / `approved` / `rejected`
- Claims visible only to item owner and the claimer (RLS policy)

### Messaging

Direct messaging between item owner and any claimant:

- **2-message limit per participant** — enforced by DB trigger on `item_messages`
- Message count displayed in real-time
- Profile pictures and names shown per message
- Custom ScrollArea with styled scrollbar
- CSRF protection on all message submissions

### Automated Cleanup

The `campus_cron` service calls `POST /api/cron/cleanup-expired-items` daily at 2 AM (protected by `CRON_SECRET`). This function:

1. Moves expired `lost_items` rows to `lost_items_archive`
2. Deletes associated claims and messages

---

## Database Schema

### `public.lost_items`

| Column          | Type        | Notes                               |
| --------------- | ----------- | ----------------------------------- |
| `id`            | UUID        | Primary key                         |
| `user_id`       | UUID        | References `auth.users`             |
| `title`         | TEXT        |                                     |
| `description`   | TEXT        | GIN full-text indexed with title    |
| `category`      | TEXT        |                                     |
| `status`        | TEXT        | `lost` or `found`                   |
| `location`      | TEXT        |                                     |
| `reward`        | DECIMAL     | Optional                            |
| `image_url`     | TEXT        | Supabase Storage URL                |
| `claimed_at`    | TIMESTAMPTZ | Set when first claim approved       |
| `expires_at`    | TIMESTAMPTZ | Set by trigger on INSERT (+7 days)  |
| `message_count` | INTEGER     | Denormalized; maintained by trigger |
| `created_at`    | TIMESTAMPTZ |                                     |

### `public.claims`

| Column       | Type        | Notes                               |
| ------------ | ----------- | ----------------------------------- |
| `id`         | UUID        | Primary key                         |
| `item_id`    | UUID        | References `lost_items`             |
| `user_id`    | UUID        | Claimer                             |
| `message`    | TEXT        | Claim description                   |
| `status`     | TEXT        | `pending` / `approved` / `rejected` |
| `created_at` | TIMESTAMPTZ |                                     |

### `public.item_messages`

| Column        | Type        | Notes                     |
| ------------- | ----------- | ------------------------- |
| `id`          | UUID        | Primary key               |
| `item_id`     | UUID        | References `lost_items`   |
| `sender_id`   | UUID        |                           |
| `receiver_id` | UUID        |                           |
| `message`     | TEXT        |                           |
| `is_read`     | BOOLEAN     | Receiver can UPDATE (RLS) |
| `created_at`  | TIMESTAMPTZ |                           |

### `public.lost_items_archive`

Write-only archive of expired items. No UI reads from it currently.

---

## API Endpoints

| Method   | Endpoint                   | Description                                    |
| -------- | -------------------------- | ---------------------------------------------- |
| `GET`    | `/api/lost-items`          | List active items (paginated, filterable)      |
| `POST`   | `/api/lost-items`          | Create new item (CSRF protected)               |
| `GET`    | `/api/lost-items/[id]`     | Get single item                                |
| `PUT`    | `/api/lost-items/[id]`     | Update item (owner only, CSRF)                 |
| `DELETE` | `/api/lost-items/[id]`     | Delete item (owner/admin, CSRF)                |
| `GET`    | `/api/lost-items/messages` | Get messages for an item                       |
| `POST`   | `/api/lost-items/messages` | Send a message (CSRF, 2-msg limit)             |
| `GET`    | `/api/claims`              | List claims (owner sees all; claimer sees own) |
| `POST`   | `/api/claims`              | Submit a claim (CSRF)                          |
| `PUT`    | `/api/claims/[id]`         | Update claim status (owner only, CSRF)         |

---

## Related Documentation

- [Features](FEATURES.md) — feature overview
- [API Documentation](API_DOCUMENTATION.md) — full API reference
