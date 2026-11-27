\set ON_ERROR_STOP on
\getenv DB_OWNER POSTGRES_USER

DO $$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname IN ('public', 'auth') AND rowsecurity
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS campusconnect_app_access ON %I.%I', target.schemaname, target.tablename);
    EXECUTE format('DROP POLICY IF EXISTS campusconnect_backup_read ON %I.%I', target.schemaname, target.tablename);
    EXECUTE format('DROP POLICY IF EXISTS campusconnect_cron_access ON %I.%I', target.schemaname, target.tablename);
  END LOOP;
END
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA public, auth FROM campusconnect_app, campusconnect_backup, campusconnect_cron;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public, auth FROM campusconnect_app, campusconnect_backup, campusconnect_cron;
REVOKE ALL ON SCHEMA public, auth FROM campusconnect_app, campusconnect_backup, campusconnect_cron;
REVOKE UPDATE (name, roll_number, semester, branch, profile_picture, last_login, updated_at)
ON public.profiles FROM campusconnect_app;
REVOKE ALL ON FUNCTION public.cleanup_expired_items() FROM campusconnect_app, campusconnect_cron;
SELECT format('REVOKE CONNECT ON DATABASE %I FROM campusconnect_app, campusconnect_cron, campusconnect_backup', current_database())
\gexec

ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA public
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM campusconnect_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA auth
  REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM campusconnect_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA public
  REVOKE SELECT ON TABLES FROM campusconnect_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA auth
  REVOKE SELECT ON TABLES FROM campusconnect_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA public
  REVOKE USAGE, SELECT, UPDATE ON SEQUENCES FROM campusconnect_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA auth
  REVOKE USAGE, SELECT, UPDATE ON SEQUENCES FROM campusconnect_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA public
  REVOKE SELECT ON SEQUENCES FROM campusconnect_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA auth
  REVOKE SELECT ON SEQUENCES FROM campusconnect_backup;

DROP ROLE campusconnect_app_login;
DROP ROLE campusconnect_cron_login;
DROP ROLE campusconnect_backup_login;
DROP ROLE campusconnect_app;
DROP ROLE campusconnect_cron;
DROP ROLE campusconnect_backup;
