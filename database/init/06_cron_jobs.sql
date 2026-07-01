-- Setup pg_cron for automatic item expiry
-- This runs daily to clean up expired items

BEGIN;

-- Enable pg_cron extension (only works if available in Supabase)
-- Note: In local Supabase, pg_cron may not be available
-- For production, use Supabase's built-in cron jobs via dashboard

-- Check if pg_cron is available
DO $$
BEGIN
  -- Try to create extension if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'
  ) THEN
    BEGIN
      CREATE EXTENSION IF NOT EXISTS pg_cron;
      RAISE NOTICE 'pg_cron extension created successfully';
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'pg_cron extension not available - will use alternative method';
    END;
  END IF;
END $$;

-- Schedule daily cleanup job (runs at 2 AM every day)
-- This will only work if pg_cron is available
DO $$
DECLARE
  cron_enabled BOOLEAN;
BEGIN
  -- Check if pg_cron is available
  SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') INTO cron_enabled;

  IF cron_enabled THEN
    -- Remove existing job if it exists (ignore errors)
    BEGIN
      PERFORM cron.unschedule('archive-expired-lost-items');
    EXCEPTION WHEN OTHERS THEN
      -- Job doesn't exist, that's fine
      NULL;
    END;

    -- Schedule new job
    PERFORM cron.schedule(
      'archive-expired-lost-items',
      '0 2 * * *',  -- Run at 2 AM daily
      'SELECT archive_expired_items()'
    );

    RAISE NOTICE 'Scheduled daily cleanup job successfully';
  ELSE
    RAISE NOTICE 'pg_cron extension not available - use external cron or manual cleanup';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Could not schedule cron job: %', SQLERRM;
  RAISE NOTICE 'You can manually call archive_expired_items() or set up external cron';
END $$;

COMMIT;

-- Alternative: Create a function that can be called via API
-- This allows you to set up an external cron job (e.g., via Docker cron or CI/CD)
CREATE OR REPLACE FUNCTION public.cleanup_expired_items()
RETURNS json AS $$
DECLARE
  result json;
BEGIN
  -- Archive expired items
  SELECT json_build_object(
    'archived_count', archive_expired_items(),
    'timestamp', NOW()
  ) INTO result;

  RETURN result;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute permission to authenticated users (you may want to restrict this)
GRANT EXECUTE ON FUNCTION public.cleanup_expired_items() TO authenticated;

COMMENT ON FUNCTION public.cleanup_expired_items() IS
  'Archives expired lost and found items. Can be called via API for external cron jobs.';
