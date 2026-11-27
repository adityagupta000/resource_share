BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.claims
    WHERE claim_status = 'approved'
    GROUP BY item_id
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot enforce one approved claim per item: duplicate approved claims must be resolved first';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_one_approved_per_item
  ON public.claims(item_id)
  WHERE claim_status = 'approved';

COMMIT;
