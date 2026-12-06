-- Coordinate deployment: the previous app version writes synthetic claim and
-- decision notices to item_messages. Those writes are intentionally rejected
-- by the new guard, so pause app traffic, apply this migration, deploy the
-- updated app to all instances, then restore traffic before accepting writes.
BEGIN;

ALTER TABLE public.claims
  ADD COLUMN IF NOT EXISTS conversation_opened_at TIMESTAMPTZ;

-- Only existing owner-authored replies count as an opened conversation.
-- Preserve old automatic decision notices as history without treating them
-- as a reply; pending requests without a genuine reply remain closed to the
-- requester until the owner sends a new message.
UPDATE public.claims c
SET conversation_opened_at = (
  SELECT MIN(im.sent_at)
  FROM public.item_messages im
  JOIN public.lost_items li ON li.id = im.item_id
  WHERE im.item_id = c.item_id
    AND im.sender_id = li.user_id
    AND im.receiver_id = c.claimer_id
    AND im.message_text NOT LIKE 'Claim submitted: %'
    AND im.message_text NOT LIKE 'Your claim for % has been approved.%'
    AND im.message_text NOT LIKE 'Your claim for % was not approved.%'
)
WHERE c.conversation_opened_at IS NULL
  AND c.claim_status IN ('pending', 'approved')
  AND EXISTS (
    SELECT 1
    FROM public.item_messages im
    JOIN public.lost_items li ON li.id = im.item_id
    WHERE im.item_id = c.item_id
      AND im.sender_id = li.user_id
      AND im.receiver_id = c.claimer_id
      AND im.message_text NOT LIKE 'Claim submitted: %'
      AND im.message_text NOT LIKE 'Your claim for % has been approved.%'
      AND im.message_text NOT LIKE 'Your claim for % was not approved.%'
  );

CREATE OR REPLACE FUNCTION public.check_message_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  sender_message_count INTEGER;
  item_owner_id UUID;
  item_status VARCHAR(50);
  item_expires_at TIMESTAMPTZ;
  sender_claim_status VARCHAR(50);
  sender_conversation_opened_at TIMESTAMPTZ;
BEGIN
  SELECT user_id, status, expires_at
  INTO item_owner_id, item_status, item_expires_at
  FROM public.lost_items
  WHERE id = NEW.item_id
  FOR UPDATE;

  IF NOT FOUND OR item_owner_id IS NULL THEN
    RAISE EXCEPTION 'Lost item does not exist';
  END IF;

  IF item_status = 'expired'
     OR (item_expires_at IS NOT NULL AND item_expires_at <= NOW()) THEN
    RAISE EXCEPTION 'CONVERSATION_EXPIRED';
  END IF;

  IF NEW.sender_id = item_owner_id THEN
    SELECT claim_status, conversation_opened_at
    INTO sender_claim_status, sender_conversation_opened_at
    FROM public.claims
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

  IF NEW.receiver_id <> item_owner_id THEN
    RAISE EXCEPTION 'CONVERSATION_FORBIDDEN';
  END IF;

  SELECT claim_status, conversation_opened_at
  INTO sender_claim_status, sender_conversation_opened_at
  FROM public.claims
  WHERE item_id = NEW.item_id
    AND claimer_id = NEW.sender_id
  FOR UPDATE;

  IF NOT FOUND THEN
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

  SELECT COUNT(*) INTO sender_message_count
  FROM public.item_messages
  WHERE item_id = NEW.item_id
    AND sender_id = NEW.sender_id;

  IF sender_message_count >= 2 THEN
    RAISE EXCEPTION 'You can only send up to 2 messages per item';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_message_limit_trigger
  ON public.item_messages;
CREATE TRIGGER check_message_limit_trigger
  BEFORE INSERT ON public.item_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.check_message_limit();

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

COMMIT;
