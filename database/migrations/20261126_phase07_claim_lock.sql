-- Preserve one approved claim per item and serialize decision writes.
CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_one_approved_per_item
  ON public.claims(item_id)
  WHERE claim_status = 'approved';

CREATE OR REPLACE FUNCTION public.check_claim_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  approved_count integer;
BEGIN
  IF NEW.claim_status = 'approved' THEN
    SELECT count(*) INTO approved_count
    FROM public.claims
    WHERE item_id = NEW.item_id
      AND claim_status = 'approved'
      AND id <> NEW.id;
    IF approved_count > 0 THEN
      RAISE EXCEPTION 'An approved claim already exists for this item';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_claim_decision_trigger ON public.claims;
CREATE TRIGGER check_claim_decision_trigger
  BEFORE UPDATE OF claim_status ON public.claims
  FOR EACH ROW
  EXECUTE FUNCTION public.check_claim_decision();
