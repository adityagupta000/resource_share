BEGIN;

CREATE OR REPLACE FUNCTION auth.cleanup_expired_sessions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth, pg_temp
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM auth.sessions
  WHERE expires_at < NOW();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION auth.cleanup_expired_sessions() FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO campusconnect_cron;
GRANT EXECUTE ON FUNCTION auth.cleanup_expired_sessions() TO campusconnect_cron;

DROP FUNCTION IF EXISTS public.cleanup_old_audit_logs();
CREATE FUNCTION public.cleanup_old_audit_logs()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  deleted_count INTEGER;
BEGIN
  DELETE FROM public.security_audit_log
  WHERE created_at < NOW() - INTERVAL '90 days';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_old_audit_logs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_old_audit_logs() TO campusconnect_cron;

DO $$
DECLARE
  scheduled_job RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND to_regclass('cron.job') IS NOT NULL THEN
    FOR scheduled_job IN
      SELECT jobid
      FROM cron.job
      WHERE jobname IN (
        'cleanup-expired-sessions',
        'archive-expired-lost-items'
      )
    LOOP
      PERFORM cron.unschedule(scheduled_job.jobid);
    END LOOP;
  END IF;
END
$$;

COMMIT;
