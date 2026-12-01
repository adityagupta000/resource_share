-- Compose and hosted cleanup workers call this function; the worker is the
-- supported scheduler for expired lost-item archival.
CREATE OR REPLACE FUNCTION public.cleanup_expired_items()
RETURNS json AS $$
DECLARE
  result json;
BEGIN
  SELECT json_build_object(
    'archived_count', archive_expired_items(),
    'timestamp', NOW()
  ) INTO result;

  RETURN result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

COMMENT ON FUNCTION public.cleanup_expired_items() IS
  'Archives expired lost and found items. The Compose cron worker also removes queued private files.';
