# Lost & Found System

## Overview

The Lost & Found system allows users to post, claim, and message about lost or found campus items. It includes automatic expiry, claim lifecycle management, and direct messaging with enforced limits.

---

## Request and conversation lifecycle

```mermaid
flowchart TD
    P["Owner posts lost or found item"] --> E["Expiry trigger sets seven-day timer"]
    E --> C["One or more people submit private requests"]
    C --> R["Owner reviews requests independently"]
    R --> M["Owner replies to a requester"]
    M --> O["That conversation opens"]
    R --> J["Owner declines one request"]
    R --> A["Owner confirms return or recovery"]
    A --> T["Item closes to new requests"]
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

### Context-aware request form

The claim UI adapts based on item status:

| Item status | Button                  | Request note                                                    |
| ----------- | ----------------------- | --------------------------------------------------------------- |
| `lost`      | "I have information"    | A short note describing where and when the item was seen        |
| `found`     | "Claim this item"       | A private identifying detail for the poster to verify ownership |

**Constraints:**

- One request per person per item (`check_existing_claim_trigger` and the unique constraint)
- Multiple people may have pending requests for an open item
- A request creates no chat message and does not change item status or expiry
- Request notes are visible only to the poster and that requester
- Request states are pending, approved, or rejected; the conversation is separately waiting or open
- Claim visibility is authorized by the application for the item owner and the claimer; the shared app database role does not provide per-user RLS isolation
- The poster's first successfully inserted reply opens only that request's conversation
- Declining one request leaves other pending requests eligible for review
- Approving a found-item claim or confirming recovery for a lost item closes the item to new requests and rejects other pending requests
- Losing and declined requesters retain authorized read access to their conversation history, but cannot send new messages

### Messaging

Direct messaging is scoped to an authorized request:

- **2-message limit per participant** — enforced by DB trigger on `item_messages`
- A requester cannot send until the poster has successfully replied to open that conversation
- Database checks prevent writes to unopened, declined, competing, or expired conversations
- The poster can open each pending request independently; a first reply or request never selects a winner
- Message count displayed in real-time
- Names shown per message
- Custom ScrollArea with styled scrollbar
- CSRF protection on all message submissions

The final decision is separate from opening a conversation. Before approving or confirming recovery, the poster is asked to verify identifying information and the return or recovery. The confirmation explains that the item will close to new requests and the other pending requests will be declined.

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

| Column                    | Type        | Notes                                             |
| ------------------------- | ----------- | ------------------------------------------------- |
| `id`                      | UUID        | Primary key                                       |
| `item_id`                 | UUID        | References `lost_items`                           |
| `claimer_id`              | UUID        | Requester                                         |
| `claim_description`       | TEXT        | Private request note                              |
| `claim_status`            | TEXT        | `pending` / `approved` / `rejected`               |
| `conversation_opened_at`  | TIMESTAMPTZ | Set only after the poster's first real reply      |
| `claimed_at`              | TIMESTAMPTZ | Request submission time                           |
| `resolved_at`             | TIMESTAMPTZ | Set when approved or rejected                     |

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

Existing databases must apply
`database/migrations/20261206_phase07_claim_conversation_opening.sql` before the updated
application accepts traffic. This is a deliberately incompatible transition for old
application instances: the old claim route writes a synthetic requester-authored
"Claim submitted" message, which the new database guard rejects. Do not run old and new
application versions concurrently for claim or message writes.

Use this deployment order:

1. Pause public traffic and stop/drain every old application instance so no old claim or
   message write can race with the schema change.
2. Apply the forward migration using the normal database migration process.
3. Deploy the new application version to every instance.
4. Resume traffic only after old instances are confirmed stopped and the new version is
   serving all requests.

The migration adds `conversation_opened_at` and updates the database message guard. Existing
owner-authored replies are backfilled as opened conversations; synthetic claim and decision
notices do not count as replies. Existing pending requests with no identifiable genuine owner
reply remain unopened. Their history is retained, and the poster can open them by sending a
new reply. Existing approved conversations remain available when an actual owner reply can be
identified; approval notices alone do not open them.

The normal migration runner is forward-only. Keep this migration during application
rollbacks: older application code is not compatible with its message-write guard. A database
rollback requires a separate review of messages and claim state and must not be treated as an
automatic operation.
