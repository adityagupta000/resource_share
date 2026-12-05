BEGIN;

CREATE OR REPLACE FUNCTION public.resolve_claims_for_winner()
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
    FROM public.lost_items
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

    UPDATE public.lost_items
    SET status = 'claimed',
        claimed_at = COALESCE(claimed_at, NOW()),
        expires_at = NOW() + INTERVAL '24 hours'
    WHERE id = NEW.item_id;

    UPDATE public.claims
    SET claim_status = 'rejected', resolved_at = NOW()
    WHERE item_id = NEW.item_id
      AND id <> NEW.id
      AND claim_status = 'pending';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS resolve_claims_for_winner_trigger ON public.claims;
CREATE TRIGGER resolve_claims_for_winner_trigger
  AFTER UPDATE OF claim_status ON public.claims
  FOR EACH ROW
  EXECUTE FUNCTION public.resolve_claims_for_winner();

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
    SELECT claim_status
    INTO sender_claim_status
    FROM public.claims
    WHERE item_id = NEW.item_id
      AND claimer_id = NEW.receiver_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'CONVERSATION_FORBIDDEN';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.receiver_id <> item_owner_id THEN
    RAISE EXCEPTION 'CONVERSATION_FORBIDDEN';
  END IF;

  SELECT claim_status
  INTO sender_claim_status
  FROM public.claims
  WHERE item_id = NEW.item_id
    AND claimer_id = NEW.sender_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONVERSATION_FORBIDDEN';
  END IF;
  IF sender_claim_status = 'rejected'
     OR (item_status = 'claimed' AND sender_claim_status <> 'approved') THEN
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

DROP TRIGGER IF EXISTS check_message_limit_trigger ON public.item_messages;
CREATE TRIGGER check_message_limit_trigger
  BEFORE INSERT ON public.item_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.check_message_limit();

COMMIT;
