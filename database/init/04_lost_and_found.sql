-- Lost and Found Improvements Migration
-- 1. Add expiry tracking columns
-- 2. Add message count tracking
-- 3. Add automatic expiry functions
-- 4. Add scheduled jobs for cleanup

BEGIN;

-- ============================================
-- 1. ADD NEW COLUMNS TO LOST_ITEMS
-- ============================================

-- Add claimed_at timestamp to track when item was claimed
ALTER TABLE public.lost_items
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP WITH TIME ZONE;

-- Set expires_at for existing items (7 days from created_at)
UPDATE public.lost_items
  SET expires_at = created_at + INTERVAL '7 days'
  WHERE expires_at IS NULL;

-- Create trigger to auto-set expires_at on insert
CREATE OR REPLACE FUNCTION set_item_expiry()
RETURNS TRIGGER AS $$
BEGIN
  NEW.expires_at := NEW.created_at + INTERVAL '7 days';
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_lost_item_expiry ON lost_items;
CREATE TRIGGER set_lost_item_expiry
  BEFORE INSERT ON lost_items
  FOR EACH ROW
  EXECUTE FUNCTION set_item_expiry();

-- Create trigger to set claimed_at when status changes to claimed
CREATE OR REPLACE FUNCTION set_claimed_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'claimed' AND OLD.status != 'claimed' THEN
    NEW.claimed_at := NOW();
    -- Set expiry to 24 hours from claim
    NEW.expires_at := NOW() + INTERVAL '24 hours';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_claimed_at_trigger ON lost_items;
CREATE TRIGGER set_claimed_at_trigger
  BEFORE UPDATE ON lost_items
  FOR EACH ROW
  EXECUTE FUNCTION set_claimed_timestamp();

-- ============================================
-- 2. ADD MESSAGE COUNT COLUMN TO LOST_ITEMS
-- ============================================

ALTER TABLE public.lost_items
  ADD COLUMN IF NOT EXISTS message_count INTEGER DEFAULT 0;

-- Update existing counts
UPDATE public.lost_items li
  SET message_count = (
    SELECT COUNT(DISTINCT sender_id)
    FROM item_messages im
    WHERE im.item_id = li.id
      AND im.sender_id != li.user_id
  );

-- Create function to update message count
CREATE OR REPLACE FUNCTION update_item_message_count()
RETURNS TRIGGER AS $$
BEGIN
  -- Only count messages FROM non-owners TO owners
  IF TG_OP = 'INSERT' THEN
    UPDATE lost_items
    SET message_count = (
      SELECT COUNT(DISTINCT sender_id)
      FROM item_messages
      WHERE item_id = NEW.item_id
        AND sender_id != (SELECT user_id FROM lost_items WHERE id = NEW.item_id)
    )
    WHERE id = NEW.item_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_message_count_trigger ON item_messages;
CREATE TRIGGER update_message_count_trigger
  AFTER INSERT ON item_messages
  FOR EACH ROW
  EXECUTE FUNCTION update_item_message_count();

-- ============================================
-- 3. FUNCTION TO ARCHIVE/DELETE EXPIRED ITEMS
-- ============================================

-- Create archive table for expired items (optional - for audit trail)
CREATE TABLE IF NOT EXISTS public.lost_items_archive (
  LIKE public.lost_items INCLUDING ALL,
  archived_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  archive_reason VARCHAR(100)
);

ALTER TABLE public.lost_items_archive
  DROP CONSTRAINT IF EXISTS lost_items_archive_user_id_fkey;
ALTER TABLE public.lost_items_archive
  ADD CONSTRAINT lost_items_archive_user_id_fkey
  FOREIGN KEY (user_id)
  REFERENCES auth.users(id)
  ON DELETE CASCADE;

-- Function to archive expired items
CREATE OR REPLACE FUNCTION archive_expired_items()
RETURNS INTEGER AS $$
DECLARE
  expired_ids UUID[];
  archived_count INTEGER;
BEGIN
  SELECT COALESCE(array_agg(id), ARRAY[]::UUID[])
  INTO expired_ids
  FROM (
    SELECT id
    FROM lost_items
    WHERE expires_at IS NOT NULL AND expires_at < NOW()
    FOR UPDATE
  ) locked_expired_items;

  IF cardinality(expired_ids) = 0 THEN
    RETURN 0;
  END IF;

  UPDATE public.file_assets
  SET status = 'pending_deletion', expires_at = NULL
  WHERE purpose = 'lost_item'
    AND status = 'active'
    AND lost_item_id = ANY(expired_ids);

  WITH deleted AS (
    DELETE FROM lost_items
    WHERE id = ANY(expired_ids)
    RETURNING *
  ),
  archived AS (
    INSERT INTO lost_items_archive (
      id, user_id, title, description, category, location,
      item_image_url, status, date_lost, reward_offered,
      created_at, updated_at, claimed_at, expires_at, message_count,
      archive_reason
    )
    SELECT
      id, user_id, title, description, category, location,
      item_image_url, status, date_lost, reward_offered,
      created_at, updated_at, claimed_at, expires_at, message_count,
      CASE
        WHEN status = 'claimed' THEN 'claimed_expired'
        ELSE 'expired'
      END
    FROM deleted
    RETURNING id
  )
  SELECT count(*) INTO archived_count FROM archived;

  RAISE NOTICE 'Archived % expired items', archived_count;
  RETURN archived_count;
END;
$$ LANGUAGE plpgsql;

-- ============================================
-- 4. UPDATE RLS POLICIES TO EXCLUDE EXPIRED ITEMS
-- ============================================

-- Update view policy to exclude expired items
DROP POLICY IF EXISTS "Users can view all lost items" ON lost_items;
CREATE POLICY "Users can view all lost items" ON lost_items
  FOR SELECT
  USING (expires_at > NOW() OR user_id = auth.uid());

-- ============================================
-- 5. CREATE INDEXES FOR EXPIRY QUERIES
-- ============================================

CREATE INDEX IF NOT EXISTS idx_lost_items_expires_at ON lost_items(expires_at);
CREATE INDEX IF NOT EXISTS idx_lost_items_message_count ON lost_items(message_count);
CREATE INDEX IF NOT EXISTS idx_lost_items_claimed_at ON lost_items(claimed_at) WHERE claimed_at IS NOT NULL;

-- ============================================
-- 6. ADD CONSTRAINT TO ENFORCE MESSAGE LIMIT
-- ============================================

-- Function to check message limit before insert
CREATE OR REPLACE FUNCTION check_message_limit()
RETURNS TRIGGER AS $$
DECLARE
  sender_message_count INTEGER;
  item_owner_id UUID;
  item_status VARCHAR(50);
  item_expires_at TIMESTAMPTZ;
  sender_claim_status VARCHAR(50);
  sender_conversation_opened_at TIMESTAMPTZ;
BEGIN
  -- Serialize the per-item message count with concurrent inserts.
  SELECT user_id, status, expires_at
  INTO item_owner_id, item_status, item_expires_at
  FROM public.lost_items
  WHERE id = NEW.item_id
  FOR UPDATE;

  IF item_owner_id IS NULL THEN
    RAISE EXCEPTION 'Lost item does not exist';
  END IF;

  IF item_status = 'expired'
     OR (item_expires_at IS NOT NULL AND item_expires_at <= NOW()) THEN
    RAISE EXCEPTION 'CONVERSATION_EXPIRED';
  END IF;

  IF NEW.sender_id = item_owner_id THEN
    SELECT claim_status, conversation_opened_at
    INTO sender_claim_status, sender_conversation_opened_at
    FROM claims
    WHERE item_id = NEW.item_id
      AND claimer_id = NEW.receiver_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'CONVERSATION_FORBIDDEN';
    END IF;

    IF NEW.message_text LIKE 'Claim submitted: %'
       OR NEW.message_text LIKE 'Your claim for % has been approved.%'
       OR NEW.message_text LIKE 'Your claim for % was not approved.%' THEN
      RAISE EXCEPTION 'CONVERSATION_NOTICE_NOT_ALLOWED';
    END IF;

    IF NOT (
      (item_status IN ('lost', 'found') AND sender_claim_status = 'pending')
      OR (item_status = 'claimed' AND sender_claim_status = 'approved')
    ) THEN
      RAISE EXCEPTION 'CONVERSATION_CLOSED';
    END IF;

    RETURN NEW;
  END IF;

  SELECT claim_status, conversation_opened_at
  INTO sender_claim_status, sender_conversation_opened_at
  FROM public.claims
  WHERE item_id = NEW.item_id AND claimer_id = NEW.sender_id
  FOR UPDATE;

  IF sender_claim_status IS NULL THEN
    RAISE EXCEPTION 'CONVERSATION_FORBIDDEN';
  END IF;

  IF NEW.receiver_id <> item_owner_id THEN
    RAISE EXCEPTION 'CONVERSATION_FORBIDDEN';
  END IF;

  IF NOT (
    (
      item_status IN ('lost', 'found')
      AND sender_claim_status = 'pending'
      AND sender_conversation_opened_at IS NOT NULL
    )
    OR (
      item_status = 'claimed'
      AND sender_claim_status = 'approved'
      AND sender_conversation_opened_at IS NOT NULL
    )
  ) THEN
    RAISE EXCEPTION 'CONVERSATION_CLOSED';
  END IF;

  -- Count how many messages this sender has already sent for this item
  SELECT COUNT(*) INTO sender_message_count
  FROM public.item_messages
  WHERE item_id = NEW.item_id
    AND sender_id = NEW.sender_id;

  -- Enforce 2 message limit per sender per item
  IF sender_message_count >= 2 THEN
    RAISE EXCEPTION 'You can only send up to 2 messages per item';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS check_message_limit_trigger ON item_messages;
CREATE TRIGGER check_message_limit_trigger
  BEFORE INSERT ON item_messages
  FOR EACH ROW
  EXECUTE FUNCTION check_message_limit();

CREATE OR REPLACE FUNCTION public.open_claim_conversation_after_owner_reply()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  item_owner_id UUID;
BEGIN
  SELECT user_id
  INTO item_owner_id
  FROM public.lost_items
  WHERE id = NEW.item_id;

  IF NEW.sender_id = item_owner_id THEN
    UPDATE public.claims
    SET conversation_opened_at = COALESCE(conversation_opened_at, NEW.sent_at)
    WHERE item_id = NEW.item_id
      AND claimer_id = NEW.receiver_id
      AND claim_status IN ('pending', 'approved');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS open_claim_conversation_after_owner_reply_trigger
  ON public.item_messages;
CREATE TRIGGER open_claim_conversation_after_owner_reply_trigger
  AFTER INSERT ON public.item_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.open_claim_conversation_after_owner_reply();

-- ============================================
-- 7. PREVENT DUPLICATE CLAIMS BY SAME USER
-- ============================================

-- Function to check if user already claimed
CREATE OR REPLACE FUNCTION check_existing_claim()
RETURNS TRIGGER AS $$
DECLARE
  item_owner_id UUID;
BEGIN
  -- Get the item owner
  SELECT user_id INTO item_owner_id
  FROM lost_items
  WHERE id = NEW.item_id;

  -- Prevent owner from claiming their own item
  IF NEW.claimer_id = item_owner_id THEN
    RAISE EXCEPTION 'You cannot claim your own item';
  END IF;

  -- Check for existing claim (already handled by UNIQUE constraint, but adding explicit check)
  IF EXISTS (
    SELECT 1 FROM claims
    WHERE item_id = NEW.item_id
      AND claimer_id = NEW.claimer_id
  ) THEN
    RAISE EXCEPTION 'You have already submitted a claim for this item';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS check_existing_claim_trigger ON claims;
CREATE TRIGGER check_existing_claim_trigger
  BEFORE INSERT ON claims
  FOR EACH ROW
  EXECUTE FUNCTION check_existing_claim();

CREATE OR REPLACE FUNCTION resolve_claims_for_winner()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  item_status VARCHAR(50);
  item_expires_at TIMESTAMPTZ;
BEGIN
  IF NEW.claim_status = 'approved'
     AND OLD.claim_status IS DISTINCT FROM NEW.claim_status THEN
    SELECT status, expires_at
    INTO item_status, item_expires_at
    FROM lost_items
    WHERE id = NEW.item_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ITEM_NOT_FOUND';
    END IF;
    IF item_status = 'expired'
       OR (item_expires_at IS NOT NULL AND item_expires_at <= NOW()) THEN
      RAISE EXCEPTION 'ITEM_EXPIRED';
    END IF;
    IF item_status = 'claimed' THEN
      RAISE EXCEPTION 'ITEM_CLAIMED';
    END IF;

    UPDATE lost_items
    SET status = 'claimed',
        claimed_at = COALESCE(claimed_at, NOW()),
        expires_at = NOW() + INTERVAL '24 hours'
    WHERE id = NEW.item_id;

    UPDATE claims
    SET claim_status = 'rejected', resolved_at = NOW()
    WHERE item_id = NEW.item_id
      AND id <> NEW.id
      AND claim_status = 'pending';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS resolve_claims_for_winner_trigger ON claims;
CREATE TRIGGER resolve_claims_for_winner_trigger
  AFTER UPDATE OF claim_status ON claims
  FOR EACH ROW
  EXECUTE FUNCTION resolve_claims_for_winner();

COMMIT;
