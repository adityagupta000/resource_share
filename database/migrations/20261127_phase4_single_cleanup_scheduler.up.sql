DO $$
DECLARE
  scheduled_job RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    FOR scheduled_job IN
      SELECT jobid
      FROM cron.job
      WHERE jobname = 'archive-expired-lost-items'
    LOOP
      PERFORM cron.unschedule(scheduled_job.jobid);
    END LOOP;
  END IF;
END
$$;
