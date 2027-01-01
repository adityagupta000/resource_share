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
- Status: `lost`, `found` or `claimed`
- Automatic `expires_at` set on INSERT (7-day trigger: `set_lost_item_expiry`)

### Context-aware request form

The claim UI adapts based on item status:

| Item status | Button               | Request note                                                    |
| ----------- | -------------------- | --------------------------------------------------------------- |
| `lost`      | "I have information" | A short note describing where and when the item was seen        |
| `found`     | "Claim this item"    | A private identifying detail for the poster to verify ownership |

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

- **2-message limit per requester** — enforced by DB trigger on `item_messages`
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

| Column           | Type        | Notes                                                     |
| ---------------- | ----------- | --------------------------------------------------------- |
| `id`             | UUID        | Primary key                                               |
| `user_id`        | UUID        | References `public.profiles`                                   |
| `title`          | VARCHAR        |                                                           |
| `description`    | TEXT        | GIN full-text indexed with title                          |
| `category`       | VARCHAR        |                                                           |
| `status`         | VARCHAR        | `lost`, `found` or `claimed`                                         |
| `location`       | VARCHAR        |                                                           |
| `reward_offered`         | VARCHAR(255)     | Optional                                                  |
| `item_image_url` | TEXT        | Private `/api/files/{id}` reference                       |
| `claimed_at`     | TIMESTAMPTZ | Set when first claim approved                             |
| `expires_at`     | TIMESTAMPTZ | Set on INSERT (+7 days); reset to 24 hours after approval |
| `message_count`  | INTEGER     | Denormalized; maintained by trigger                       |
| `created_at`     | TIMESTAMPTZ |                                                           |

### `public.claims`

| Column                   | Type        | Notes                                        |
| ------------------------ | ----------- | -------------------------------------------- |
| `id`                     | UUID        | Primary key                                  |
| `item_id`                | UUID        | References `lost_items`                      |
| `claimer_id`             | UUID        | Requester                                    |
| `claim_description`      | TEXT        | Private request note                         |
| `claim_status`           | TEXT        | `pending` / `approved` / `rejected`          |
| `conversation_opened_at` | TIMESTAMPTZ | Set only after the poster's first real reply |
| `claimed_at`             | TIMESTAMPTZ | Request submission time                      |
| `resolved_at`            | TIMESTAMPTZ | Set when approved or rejected                |

### `public.item_messages`

| Column        | Type        | Notes                                                                                                                             |
| ------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | UUID        | Primary key                                                                                                                       |
| `item_id`     | UUID        | References `lost_items`                                                                                                           |
| `sender_id`   | UUID        |                                                                                                                                   |
| `receiver_id` | UUID        |                                                                                                                                   |
| `message_text`     | TEXT        |                                                                                                                                   |
| `is_read`     | BOOLEAN     | Receiver-only updates are an application authorization responsibility; the current message API does not expose a mark-read update |
| `sent_at` | TIMESTAMPTZ | Message timestamp; defaults to now, nullable |

### `public.lost_items_archive`

Archive of expired items, read by the admin/moderator Archive tab with
100-row keyset pages. Moderators receive a narrower account projection.

---

## API Endpoints

| Method   | Endpoint                   | Description                                    |
| -------- | -------------------------- | ---------------------------------------------- |
| `GET`    | `/lost-and-found`          | List active items (paginated, filterable)      |
| `POST`   | `/api/lost-items`          | Create new item (CSRF protected)               |
| `GET`    | `/api/lost-items/[id]`     | Get single item                                |
| `PATCH`  | `/api/lost-items/[id]`     | Update item (owner only, CSRF)                 |
| `DELETE` | `/api/lost-items/[id]`     | Delete item (owner/admin, CSRF)                |
| `GET`    | `/api/lost-items/messages` | Get messages for an item                       |
| `POST`   | `/api/lost-items/messages` | Send a message (CSRF, 2-msg limit)             |
| `GET`    | `/lost-and-found/[id]`              | List claims (owner sees all; claimer sees own) |
| `POST`   | `/api/claims`              | Submit a claim (CSRF)                          |
| `PATCH`  | `/api/claims/[id]`         | Update claim status (owner only, CSRF)         |

---

## Related Documentation

- [Features](FEATURES.md) — feature overview
- [API Documentation](API_DOCUMENTATION.md) — full API reference

## Database rollout

Existing databases must apply
`database/migrations/20261206_phase07_claim_conversation_opening.sql` before the updated
application accepts traffic. The migration is forward-only. It adds
`claims.conversation_opened_at` and updates the database message guard. Existing
owner-authored replies are backfilled as opened conversations; synthetic claim and
decision notices do not count as replies. Existing pending requests with no identifiable
genuine owner reply remain unopened. Their history is retained, and the poster can open
them by sending a new reply. Existing approved conversations remain available when an
actual owner reply can be identified; approval notices alone do not open them.

### Deployment order and draining old instances

The old claim route inserts a claim and a synthetic requester-authored "Claim submitted"
message in one transaction. The migrated database rejects that message because the
poster has not opened the conversation. The old route therefore returns its generic 500
response and its transaction rolls back both inserts. Do not run old and new application
versions concurrently for claim or message writes.

For the Render web service, use this sequence:

1. Disable automatic deploys and pause any scheduled worker or private service that can
   write `lost_items`, `claims`, or `item_messages`. Confirm the actual Render service
   plan and instance topology before the maintenance window.
2. On a paid Render web service, enable **Settings → Maintenance Mode**. Verify that the
   public URL returns Render's maintenance response. Maintenance Mode blocks public
   requests but leaves the service running and reachable over Render's private network
   and SSH; it is not the process stop.
3. On **Compute → Manual Scaling**, disable autoscaling if enabled and scale the web
   service to **0 instances**. Wait for the Render Events page to show the scale-down
   completed. From a database admin connection, verify no sessions remain for the
   application's database login role (substitute its actual name for
   `<DB_APP_USER>`):

   ```sql
   SELECT pid, usename, state, xact_start, application_name
   FROM pg_stat_activity
   WHERE datname = current_database()
     AND usename = '<DB_APP_USER>';
   ```

   The query must return no rows. Also confirm that no other service or private caller
   using the same database role is writing these tables. Do not apply the migration
   while an old instance or writer can still reach the database.

4. Take/verify the normal database backup or point-in-time recovery coverage. Apply
   `database/migrations/20261206_phase07_claim_conversation_opening.sql` once using the
   production migration process.
5. Deploy application revision
   `539a671edb06a27c6a6258e411901b4a5937fa19` (or a later revision verified compatible
   with this schema). Restore the intended instance count while Maintenance Mode remains
   enabled. Confirm the new revision is serving and passes readiness and Lost & Found
   smoke checks.
6. Re-enable scheduled/private writers, then disable Maintenance Mode and verify public
   traffic reaches the new revision.

Render documents that Maintenance Mode is available only for paid web services and does
not stop the process. Manual scaling to zero and the completed scale-down event are
therefore separate required checks. If the deployed service does not offer both controls,
or if its plan/topology cannot be confirmed, **do not run the migration**; first arrange
an equivalent public traffic gate and a verified way to stop and drain every writer.
See [Render Maintenance Mode](https://render.com/docs/maintenance-mode) and
[Render scaling](https://render.com/docs/scaling).

### Tested backout behavior

The disposable PostgreSQL integration test applies the exact forward migration after
seeding legacy claims and messages, then exercises the old and new write behaviors:

- The old claim route's transaction shape is replayed using the application database
  role. The claim insert succeeds, the legacy synthetic message is rejected with
  `CONVERSATION_CLOSED`, and rolling back the transaction leaves the fixture at two
  claims and four original messages. No partial claim or message is left behind.
- The feature application revision above runs against the migrated schema: the poster's
  reply opens the legacy pending conversation, the requester can reply, and all six
  messages are present afterward.

If an application deployment must be backed out after migration, keep the migration and
deploy the tested compatible revision above (or a later compatible fix). Do **not**
redeploy the pre-migration application revision or run a down migration: the old claim
route is incompatible with the new guard, and reversing the guard could permit writes to
unopened or closed conversations. The schema migration preserves existing claims and
messages; restoring a database backup is not the routine application rollback procedure.

## Transaction and concurrency guarantees

`app/api/claims/route.ts` accepts a strict `item_id`/`claim_description`
body; it authenticates and applies the claim quota, locks the item, checks
owner/expiry/claimed state, then inserts a pending request in one transaction.
It creates no synthetic message. The composite unique constraint prevents
multiple claims by the same requester on an item; the owner cannot claim
their own item. A rejected request is not a license to create another row.

`app/api/claims/[id]/route.ts` accepts `action=approve|reject`. It resolves
the item ID, locks the item first and the claim second, rechecks the owner
and current state, then changes the claim. The database approval guard and
partial unique index permit at most one approved claim per item. Approval
updates the item/expiry and rejects competing pending claims transactionally.
Conflicting decisions return 409; an exception rolls the transaction back.
SQL also guards old/direct writers, subject to the database role's privileges.
This is row-level coordination, not global serialization of every request.

`app/api/lost-items/messages/route.ts` validates strict
`itemId`/`receiverId`/`messageText`, checks the session and operation quota,
then locks item and claim in that order. The database message-admission
trigger rechecks participation, expiry, request state and whether the poster
has opened the conversation. Insertion of the poster's first real reply sets
`conversation_opened_at`; a request or decision notice does not. The message
limit is two per requester within the relevant conversation, not two messages
globally across all requesters. The poster branch returns before that count check, and the UI also exempts the owner. The guard serializes relevant admissions;
the denormalized item message count is not an authorization credential.

The real PostgreSQL conversation suite includes conflicting approval calls
with observed HTTP 200/409, rollback, expiry, closed-conversation and legacy
migration behavior. Historical supplemental contention used five distinct
items, each with one pending claim, one poster reply and one claimant reply.
Two independent connections began transactions and concurrently attempted
the claimant's last slot. Each trial produced one accepted insert and one
limit rejection, committed the winner, rolled back the loser, and left exactly
two persisted claimant messages. These are actual two-connection experiments,
distinct from sequential validation and mocked route assertions. Five successful
trials are bounded runtime evidence, not proof of every possible schedule.

Reproduce core application concurrency with the real PostgreSQL setup in
[Testing](TESTING_FRAMEWORK.md), then run:

```powershell
npx jest --runInBand --runTestsByPath tests/integration/phase07-conversations-postgres.integration.test.ts
```

The optional five-trial recipe in [Performance](LOAD_TESTING_PERFORMANCE.md#two-connection-message-admission)
exposes the transaction boundaries for independent-session inspection.
No exactly-once HTTP delivery or snapshot across page requests is promised.
