# Lost & Found System

## Overview

The Lost & Found system allows users to post and claim lost items with automatic expiry, message limits, and claim tracking.

## Features

### 1. **Automatic Item Expiry**

- **7-day expiry**: Lost items remain visible for 7 days after posting
- **24-hour claim expiry**: Once claimed, items are removed after 24 hours
- **Automatic cleanup**: Daily cron job archives expired items at 2 AM

### 2. **Message Limits**

- **Both owners and non-owners** can send maximum 2 messages per conversation
- Each participant gets 2 messages to prevent spam
- Message count is displayed in real-time in the UI
- Remaining message count shows for all users
- Database enforces the limit with triggers
- CSRF protection on all message submissions

### 3. **Claim Management**

- Users can only claim once per item
- Owners cannot claim their own items
- Claim status tracking (pending/approved/rejected)
- Claims are displayed only to item owners and claimers
- **Context-aware claim forms**:
  - For LOST items: "Have Information?" - users provide sighting details
  - For FOUND items: "Claim This Item" - users prove ownership
- Dynamic placeholders and button text based on item status
- Toast notifications for successful claim submissions

### 4. **Improved Layout**

- Clean, modern card-based design
- Responsive grid layout
- Better visual hierarchy
- Hover effects and transitions
- Status badges with color coding
- **Enhanced message interface**:
  - Custom ScrollArea component with styled scrollbar
  - Real participant names displayed in message headers
  - Profile pictures shown for each message
  - Message count indicator for both parties
  - Optimistic UI updates for instant feedback

## Database Schema

### New Columns Added

#### `lost_items` table

```sql
- claimed_at: TIMESTAMP WITH TIME ZONE -- When item was claimed
- expires_at: TIMESTAMP WITH TIME ZONE -- When item will expire
- message_count: INTEGER -- Count of messages from non-owners
```

### Triggers

1. **set_item_expiry**: Auto-sets `expires_at` to 7 days from creation
2. **set_claimed_timestamp**: Sets `claimed_at` and updates `expires_at` to 24 hours when status changes to 'claimed'
3. **update_item_message_count**: Updates message count on new messages
4. **check_message_limit**: Enforces 2-message limit per user per item
5. **check_existing_claim**: Prevents duplicate claims and owner self-claims

### Functions

- **archive_expired_items()**: Moves expired items to archive table
- **cleanup_expired_items()**: API-callable function for external cron

## Automatic Cleanup

The system provides **5 automatic cleanup methods** - choose the one that fits your deployment:

### ✅ Option 1: Docker Cron Service (RECOMMENDED)

**Best for production Docker deployments**

Start the Node.js cron service container:

```bash
# Build and start the cron service
docker-compose -f docker-compose.cron.yml up -d

# Check logs
docker logs campus_cron -f

# Stop the service
docker-compose -f docker-compose.cron.yml down
```

**Features:**

- ✅ Runs automatically at 2 AM UTC daily
- ✅ Runs cleanup on startup
- ✅ Survives container restarts
- ✅ Detailed logging
- ✅ No external dependencies

**Status Check:**

```bash
docker ps | grep campus_cron
```

---

### Option 2: pg_cron (Database-level)

**Best for managed PostgreSQL instances**

The database has pg_cron enabled and configured:

```sql
-- Already configured, runs at 2 AM daily
SELECT * FROM cron.job WHERE jobname = 'archive-expired-lost-items';

-- Check last runs
SELECT * FROM cron.job_run_details
WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'archive-expired-lost-items')
ORDER BY start_time DESC LIMIT 5;
```

---

### Option 3: API Endpoint (External Cron)

**Best for managed platforms (Vercel, Railway, etc.)**

Use external cron services to call the API:

**API Endpoint:**

```bash
POST /api/cron/cleanup-expired-items
Authorization: Bearer YOUR_CRON_SECRET
```

**Example with cron-job.org:**

1. Create account at cron-job.org
2. Add new cron job:
   - URL: `https://yourdomain.com/api/cron/cleanup-expired-items`
   - Schedule: `0 2 * * *` (2 AM daily)
   - HTTP Method: POST
   - Headers: `Authorization: Bearer YOUR_CRON_SECRET`

**Example with curl:**

```bash
curl -X POST http://localhost:3000/api/cron/cleanup-expired-items \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

**Set your CRON_SECRET in `.env.local`:**

```bash
CRON_SECRET=your-random-secret-string-here
```

---

### Option 4: Manual Trigger

**For testing and one-time runs**

**Via Database:**

```bash
docker exec -i supabase_db_campus psql -U postgres -d postgres -c "SELECT archive_expired_items();"
```

**Via API:**

```bash
curl -X POST http://localhost:3000/api/cron/cleanup-expired-items \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

**Via SQL:**

```sql
SELECT archive_expired_items();
SELECT cleanup_expired_items();
```

---

## Which Option Should I Use?

| Scenario                                   | Recommended Option                |
| ------------------------------------------ | --------------------------------- |
| Running in Docker (development/production) | **Option 1: Docker Cron Service** |
| Managed PostgreSQL (AWS RDS, etc.)         | **Option 2: pg_cron**             |
| Deployed on Vercel/Netlify/Railway         | **Option 3: External Cron + API** |
| Testing/Development                        | **Option 4: Manual Trigger**      |

---

## Verification

Check if cleanup is working:

```sql
-- Check upcoming expirations
SELECT COUNT(*),
       MIN(expires_at) as next_expiry,
       MAX(expires_at) as last_expiry
FROM lost_items
WHERE expires_at > NOW();

-- Check archived items
SELECT COUNT(*),
       MAX(archived_at) as last_archive
FROM lost_items_archive;

-- Check expired but not archived (should be 0)
SELECT COUNT(*)
FROM lost_items
WHERE expires_at < NOW();
```

## API Endpoints

### Lost Items

- `GET /api/lost-items` - List all active items
- `POST /api/lost-items` - Create new item
- `GET /api/lost-items/:id` - Get item details
- `PUT /api/lost-items/:id` - Update item
- `DELETE /api/lost-items/:id` - Delete item

### Claims

- `GET /api/claims` - List user's claims
- `POST /api/claims` - Submit a claim
- `PUT /api/claims/:id` - Update claim status (owner only)

### Messages

- `GET /api/lost-items/messages?itemId=:id` - Get messages for item (returns messages with profile data)
- `POST /api/lost-items/messages` - Send a message (CSRF protected, returns message with profile)

## Usage

### Posting an Item

1. Navigate to Lost & Found
2. Click "Post Item"
3. Fill in details (title, description, location, category)
4. Optional: Add image and reward
5. Item will be visible for 7 days

### Claiming an Item

**For FOUND items (someone found your lost item):**

1. Browse items or search
2. Click on an item to view details
3. Form shows "Claim This Item"
4. Provide identifying details to prove ownership
5. Submit claim (only once per item)

**For LOST items (you have information about someone's lost item):**

1. Browse items or search
2. Click on an item to view details
3. Form shows "Have Information?"
4. Provide details about where/when you saw it
5. Submit information to help the owner

### Messaging

1. View an item detail page
2. Scroll to Messages section
3. See who you're messaging (shows participant names)
4. Send up to 2 messages per conversation
5. Both owner and claimer limited to 2 messages each
6. Message count indicator shows remaining messages
7. Messages display sender's name and profile picture
8. Custom scrollbar for better UX

### Viewing Claims (Owners Only)

1. Navigate to your posted item
2. View "Claims" section
3. Review claim descriptions
4. Approve or reject claims

## Configuration

### Expiry Times

To change expiry durations, modify the migration file:

```sql
-- Change 7-day expiry
NEW.expires_at := NEW.created_at + INTERVAL '7 days';

-- Change 24-hour claim expiry
NEW.expires_at := NOW() + INTERVAL '24 hours';
```

### Message Limit

To change the 2-message limit, modify the trigger:

```sql
IF sender_message_count >= 2 THEN  -- Change this number
  RAISE EXCEPTION 'You can only send up to 2 messages per item';
END IF;
```

## Monitoring

### Check Expired Items

```sql
SELECT COUNT(*) FROM lost_items WHERE expires_at < NOW();
```

### View Archive

```sql
SELECT * FROM lost_items_archive
ORDER BY archived_at DESC
LIMIT 10;
```

### Check Cron Status

```sql
SELECT * FROM cron.job WHERE jobname = 'archive-expired-lost-items';
```

## Troubleshooting

### Items Not Expiring

1. Check if cron job is running:

   ```sql
   SELECT * FROM cron.job_run_details
   WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'archive-expired-lost-items')
   ORDER BY start_time DESC LIMIT 5;
   ```

2. Manually trigger cleanup:
   ```sql
   SELECT archive_expired_items();
   ```

### Message Limit Not Working

Check trigger is enabled:

```sql
SELECT tgname, tgenabled FROM pg_trigger
WHERE tgrelid = 'item_messages'::regclass;
```

### Claims Not Showing

Check RLS policies:

```sql
SELECT * FROM pg_policies WHERE tablename = 'claims';
```

## Security

- RLS (Row Level Security) enabled on all tables
- Users can only view their own claims and messages
- Item owners can view all claims on their items
- Message recipients must be item owner or sender
- **CSRF protection on all write operations**:
  - Message submission protected with CSRF tokens
  - Claim submission protected with CSRF tokens
  - Item creation/update protected with CSRF tokens
- Toast notifications for all security errors
- Proper profile data sanitization in messages
- Input validation on all forms

## Performance

- Indexes on expires_at, message_count, and claim fields
- Automatic vacuum configured for high-traffic tables
- Parallel query execution enabled
- Full-text search on title and description
