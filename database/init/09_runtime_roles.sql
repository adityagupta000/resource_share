\set ON_ERROR_STOP on
\getenv DB_APP_PASSWORD DB_APP_PASSWORD
\getenv DB_CRON_PASSWORD DB_CRON_PASSWORD
\getenv DB_BACKUP_PASSWORD DB_BACKUP_PASSWORD
\getenv DB_ADMIN_ACTIONS_PASSWORD DB_ADMIN_ACTIONS_PASSWORD
\getenv DB_OWNER POSTGRES_USER

SELECT length(:'DB_APP_PASSWORD') >= 32 AS app_password_ok \gset
\if :app_password_ok
\else
\echo DB_APP_PASSWORD must contain at least 32 characters
\quit 1
\endif
SELECT length(:'DB_CRON_PASSWORD') >= 32 AS cron_password_ok \gset
\if :cron_password_ok
\else
\echo DB_CRON_PASSWORD must contain at least 32 characters
\quit 1
\endif
SELECT length(:'DB_BACKUP_PASSWORD') >= 32 AS backup_password_ok \gset
\if :backup_password_ok
\else
\echo DB_BACKUP_PASSWORD must contain at least 32 characters
\quit 1
\endif
SELECT length(:'DB_ADMIN_ACTIONS_PASSWORD') >= 32 AS admin_actions_password_ok \gset
\if :admin_actions_password_ok
\else
\echo DB_ADMIN_ACTIONS_PASSWORD must contain at least 32 characters
\quit 1
\endif

SELECT 'CREATE ROLE campusconnect_app NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_app')
\gexec
SELECT 'CREATE ROLE campusconnect_cron NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_cron')
\gexec
SELECT 'CREATE ROLE campusconnect_backup NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_backup')
\gexec
SELECT 'CREATE ROLE campusconnect_admin_actions NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_admin_actions')
\gexec

SELECT format('CREATE ROLE campusconnect_app_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'DB_APP_PASSWORD')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_app_login')
\gexec
SELECT format('CREATE ROLE campusconnect_cron_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'DB_CRON_PASSWORD')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_cron_login')
\gexec
SELECT format('CREATE ROLE campusconnect_backup_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'DB_BACKUP_PASSWORD')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_backup_login')
\gexec
SELECT format('CREATE ROLE campusconnect_admin_actions_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L', :'DB_ADMIN_ACTIONS_PASSWORD')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_admin_actions_login')
\gexec

ALTER ROLE campusconnect_app NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE campusconnect_cron NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE campusconnect_backup NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE campusconnect_admin_actions NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

ALTER ROLE campusconnect_app_login WITH LOGIN INHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'DB_APP_PASSWORD';
ALTER ROLE campusconnect_cron_login WITH LOGIN INHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'DB_CRON_PASSWORD';
ALTER ROLE campusconnect_backup_login WITH LOGIN INHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'DB_BACKUP_PASSWORD';
ALTER ROLE campusconnect_admin_actions_login WITH LOGIN INHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'DB_ADMIN_ACTIONS_PASSWORD';

CREATE TABLE IF NOT EXISTS auth.staff_action_credentials (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE auth.staff_action_credentials IS
  'Restricted Argon2id action-password hashes for active staff accounts';

GRANT campusconnect_app TO campusconnect_app_login;
GRANT campusconnect_cron TO campusconnect_cron_login;
GRANT campusconnect_backup TO campusconnect_backup_login;
GRANT campusconnect_admin_actions TO campusconnect_admin_actions_login;

SELECT format('GRANT CONNECT ON DATABASE %I TO campusconnect_app, campusconnect_cron, campusconnect_backup, campusconnect_admin_actions', current_database())
\gexec
GRANT USAGE ON SCHEMA public, auth TO campusconnect_app, campusconnect_backup;
GRANT USAGE ON SCHEMA public TO campusconnect_cron;
GRANT USAGE ON SCHEMA auth TO campusconnect_cron;
GRANT USAGE ON SCHEMA auth TO campusconnect_admin_actions;
REVOKE CREATE ON SCHEMA public, auth FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public, auth TO campusconnect_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public, auth TO campusconnect_backup;
REVOKE ALL ON TABLE auth.staff_action_credentials
  FROM PUBLIC, campusconnect_app, campusconnect_cron, campusconnect_backup,
       campusconnect_admin_actions, campusconnect_app_login,
       campusconnect_cron_login, campusconnect_backup_login,
       campusconnect_admin_actions_login;
GRANT SELECT ON TABLE auth.staff_action_credentials TO campusconnect_app;
GRANT SELECT ON public.resources, public.lost_items TO campusconnect_cron;
GRANT SELECT, UPDATE, DELETE ON public.file_assets TO campusconnect_cron;

REVOKE INSERT, DELETE, UPDATE ON public.profiles FROM campusconnect_app;
GRANT UPDATE (name, roll_number, semester, branch, profile_picture, last_login, updated_at)
ON public.profiles TO campusconnect_app;
REVOKE ALL ON FUNCTION public.cleanup_expired_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_items() TO campusconnect_app, campusconnect_cron;
REVOKE ALL ON FUNCTION auth.cleanup_expired_sessions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth.cleanup_expired_sessions() TO campusconnect_cron;
REVOKE ALL ON FUNCTION public.cleanup_old_audit_logs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_old_audit_logs() TO campusconnect_cron;

DO $admin_action_grants$
BEGIN
  IF to_regclass('auth.account_access') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON TABLE auth.account_access FROM PUBLIC, campusconnect_app, campusconnect_cron, campusconnect_backup, campusconnect_admin_actions, campusconnect_app_login, campusconnect_cron_login, campusconnect_backup_login, campusconnect_admin_actions_login';
    EXECUTE 'GRANT SELECT ON TABLE auth.account_access TO campusconnect_app, campusconnect_backup';
  END IF;

  IF to_regprocedure('auth.admin_manage_user(uuid,uuid,text,text,text)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION auth.admin_manage_user(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, campusconnect_app, campusconnect_cron, campusconnect_backup, campusconnect_app_login, campusconnect_cron_login, campusconnect_backup_login, campusconnect_admin_actions_login';
    EXECUTE 'GRANT EXECUTE ON FUNCTION auth.admin_manage_user(UUID, UUID, TEXT, TEXT, TEXT) TO campusconnect_admin_actions';
  END IF;
END
$admin_action_grants$;

GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public, auth TO campusconnect_app;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public, auth TO campusconnect_backup;

ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO campusconnect_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA auth
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO campusconnect_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA public
  GRANT SELECT ON TABLES TO campusconnect_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA auth
  GRANT SELECT ON TABLES TO campusconnect_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO campusconnect_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA auth
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO campusconnect_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA public
  GRANT SELECT ON SEQUENCES TO campusconnect_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE :"DB_OWNER" IN SCHEMA auth
  GRANT SELECT ON SEQUENCES TO campusconnect_backup;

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
    EXECUTE format('CREATE POLICY campusconnect_app_access ON %I.%I FOR ALL TO campusconnect_app USING (true) WITH CHECK (true)', target.schemaname, target.tablename);
    EXECUTE format('DROP POLICY IF EXISTS campusconnect_backup_read ON %I.%I', target.schemaname, target.tablename);
    EXECUTE format('CREATE POLICY campusconnect_backup_read ON %I.%I FOR SELECT TO campusconnect_backup USING (true)', target.schemaname, target.tablename);
  END LOOP;

  FOR target IN
    SELECT schemaname, tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN ('file_assets', 'resources', 'lost_items')
      AND rowsecurity
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS campusconnect_cron_access ON %I.%I', target.schemaname, target.tablename);
    EXECUTE format('CREATE POLICY campusconnect_cron_access ON %I.%I FOR ALL TO campusconnect_cron USING (true) WITH CHECK (true)', target.schemaname, target.tablename);
  END LOOP;
END
$$;
