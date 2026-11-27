BEGIN;

CREATE OR REPLACE FUNCTION public.archive_expired_items()
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  expired_ids UUID[];
  archived_count INTEGER;
BEGIN
  SELECT COALESCE(array_agg(id), ARRAY[]::UUID[])
  INTO expired_ids
  FROM (
    SELECT id
    FROM public.lost_items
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
    DELETE FROM public.lost_items
    WHERE id = ANY(expired_ids)
    RETURNING *
  ),
  archived AS (
    INSERT INTO public.lost_items_archive (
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

  RETURN archived_count;
END;
$$;

-- Reconcile rows orphaned by older deletion behavior. These assets no longer
-- have a live, referenced parent and cannot be shown safely from lost_items.
UPDATE public.file_assets AS f
SET status = 'pending_deletion', expires_at = NULL
WHERE f.purpose = 'lost_item'
  AND f.status = 'active'
  AND (
    f.lost_item_id IS NULL
    OR NOT EXISTS (
      SELECT 1
      FROM public.lost_items li
      WHERE li.id = f.lost_item_id
        AND li.item_image_url = ('/api/files/' || f.id::text)
    )
  );

COMMIT;
