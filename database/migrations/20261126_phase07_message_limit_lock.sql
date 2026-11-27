BEGIN;

CREATE OR REPLACE FUNCTION public.check_message_limit()
RETURNS TRIGGER AS $$
DECLARE
  sender_message_count INTEGER;
  item_owner_id UUID;
BEGIN
  SELECT user_id INTO item_owner_id
  FROM public.lost_items
  WHERE id = NEW.item_id
  FOR UPDATE;

  IF item_owner_id IS NULL THEN
    RAISE EXCEPTION 'Lost item does not exist';
  END IF;

  IF NEW.sender_id = item_owner_id THEN
    RETURN NEW;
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
$$ LANGUAGE plpgsql;

COMMIT;
