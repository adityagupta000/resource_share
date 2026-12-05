# Lost & Found System

## Overview

The Lost & Found system allows users to post, claim, and message about lost or found campus items. It includes automatic expiry, claim lifecycle management, and direct messaging with enforced limits.

---

## Lifecycle

```mermaid
flowchart TD
    P["Owner posts lost or found item"] --> E["Expiry trigger sets seven-day timer"]
    E --> C["Another user submits a claim"]
    C --> T["Claim starts 24-hour expiry countdown"]
    C --> R["Owner reviews claim"]
    R --> A["Approve"]
    R --> J["Reject"]
    E --> X["Daily Compose cleanup archives expired items"]
    T --> X
```

The database trigger is `set_lost_item_expiry`. The local Compose cleanup schedule is 02:00 UTC.

---

## Features

### Item Posting

- Title, description, category (electronics, documents, accessories, etc.)
- Location details and optional reward amount
- Image upload (stored privately and served through an authenticated file route)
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
- Claim visibility is authorized by the application for the item owner and the claimer; the shared app database role does not provide per-user RLS isolation
- Approving one claim rejects any other pending claims for the same item. The losing
  claimants keep read access to their conversation history but cannot send new messages.

### Messaging

Direct messaging between item owner and any claimant:

- **2-message limit per participant** — enforced by DB trigger on `item_messages`
- Database checks prevent messages from rejected claimants and messages on expired items.
- Message count displayed in real-time
- Profile pictures and names shown per message
- Custom ScrollArea with styled scrollbar
- CSRF protection on all message submissions

### Automated Cleanup

The Compose `cron` worker runs daily at 02:00 UTC and:

1. Moves expired `lost_items` rows to `lost_items_archive`
2. Deletes associated claims and messages

---

## Database Schema

### `public.lost_items`

| Column           | Type        | Notes                               |
| ---------------- | ----------- | ----------------------------------- |
| `id`             | UUID        | Primary key                         |
| `user_id`        | UUID        | References `auth.users`             |
| `title`          | TEXT        |                                     |
| `description`    | TEXT        | GIN full-text indexed with title    |
| `category`       | TEXT        |                                     |
| `status`         | TEXT        | `lost` or `found`                   |
| `location`       | TEXT        |                                     |
| `reward`         | DECIMAL     | Optional                            |
| `item_image_url` | TEXT        | Private `/api/files/{id}` reference |
| `claimed_at`    | TIMESTAMPTZ | Set when first claim approved       |
| `expires_at`    | TIMESTAMPTZ | Set on INSERT (+7 days); reset to 24 hours after approval |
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

| Column        | Type        | Notes                                                                                                                             |
| ------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | UUID        | Primary key                                                                                                                       |
| `item_id`     | UUID        | References `lost_items`                                                                                                           |
| `sender_id`   | UUID        |                                                                                                                                   |
| `receiver_id` | UUID        |                                                                                                                                   |
| `message`     | TEXT        |                                                                                                                                   |
| `is_read`     | BOOLEAN     | Receiver-only updates are an application authorization responsibility; the current message API does not expose a mark-read update |
| `created_at`  | TIMESTAMPTZ |                                                                                                                                   |

### `public.lost_items_archive`

Write-only archive of expired items. No UI reads from it currently.

---

## API Endpoints

| Method   | Endpoint                   | Description                                    |
| -------- | -------------------------- | ---------------------------------------------- |
| `GET`    | `/api/lost-items`          | List active items (paginated, filterable)      |
| `POST`   | `/api/lost-items`          | Create new item (CSRF protected)               |
| `GET`    | `/api/lost-items/[id]`     | Get single item                                |
| `PATCH`  | `/api/lost-items/[id]`     | Update item (owner only, CSRF)                 |
| `DELETE` | `/api/lost-items/[id]`     | Delete item (owner/admin, CSRF)                |
| `GET`    | `/api/lost-items/messages` | Get messages for an item                       |
| `POST`   | `/api/lost-items/messages` | Send a message (CSRF, 2-msg limit)             |
| `GET`    | `/api/claims`              | List claims (owner sees all; claimer sees own) |
| `POST`   | `/api/claims`              | Submit a claim (CSRF)                          |
| `PATCH`  | `/api/claims/[id]`         | Update claim status (owner only, CSRF)         |

---

## Related Documentation

- [Features](FEATURES.md) — feature overview
- [API Documentation](API_DOCUMENTATION.md) — full API reference

## Database rollout

Existing databases must apply `database/migrations/20261202_phase07_claim_message_state.sql`
before the updated application is rolled out. The migration changes database functions and
triggers only; it does not rewrite existing claims or messages. Pending claims remain
unchanged until an item is approved; then any other pending claims are marked rejected,
their messages remain readable, and new messages from those claimants are blocked.

During a mixed-version rollout, database checks also protect writes from the old application.
An old claim route still causes pending claims to be rejected on approval, but does not send
the new rejection notice. An old message route may show a generic failure when the database
blocks a rejected claimant; the updated route returns a conflict response instead.

The normal migration runner is forward-only. A code rollback should retain this migration:
it preserves the single-winner and closed-conversation rules. Removing the trigger would
reopen message writes for rejected claimants, so a full database rollback requires a separate
review of claim state and is not an automatic operation. Rejected claim rows are not
automatically restored to pending on rollback.
