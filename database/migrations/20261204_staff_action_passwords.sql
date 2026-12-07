\set ON_ERROR_STOP on
\getenv DB_OWNER POSTGRES_USER

BEGIN;

CREATE TABLE IF NOT EXISTS auth.staff_action_credentials (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE auth.staff_action_credentials IS
  'Restricted Argon2id action-password hashes for active staff accounts';

REVOKE ALL ON TABLE auth.staff_action_credentials
  FROM PUBLIC, campusconnect_app, campusconnect_cron, campusconnect_backup,
       campusconnect_admin_actions, campusconnect_app_login,
       campusconnect_cron_login, campusconnect_backup_login,
       campusconnect_admin_actions_login;
GRANT SELECT ON TABLE auth.staff_action_credentials TO campusconnect_app;

CREATE OR REPLACE FUNCTION auth.revoke_staff_action_credential_on_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth, pg_temp
AS $function$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    DELETE FROM auth.staff_action_credentials WHERE user_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS revoke_staff_action_credential_on_role_change
  ON public.profiles;
CREATE TRIGGER revoke_staff_action_credential_on_role_change
  AFTER UPDATE OF role ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION auth.revoke_staff_action_credential_on_role_change();

CREATE OR REPLACE FUNCTION auth.revoke_staff_action_credential_on_suspension()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth, pg_temp
AS $function$
BEGIN
  IF NEW.suspended_at IS NOT NULL THEN
    DELETE FROM auth.staff_action_credentials WHERE user_id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS revoke_staff_action_credential_on_suspension
  ON auth.account_access;
CREATE TRIGGER revoke_staff_action_credential_on_suspension
  AFTER INSERT OR UPDATE ON auth.account_access
  FOR EACH ROW
  EXECUTE FUNCTION auth.revoke_staff_action_credential_on_suspension();

ALTER FUNCTION auth.revoke_staff_action_credential_on_role_change()
  OWNER TO :"DB_OWNER";
ALTER FUNCTION auth.revoke_staff_action_credential_on_suspension()
  OWNER TO :"DB_OWNER";
REVOKE ALL ON FUNCTION auth.revoke_staff_action_credential_on_role_change()
  FROM PUBLIC;
REVOKE ALL ON FUNCTION auth.revoke_staff_action_credential_on_suspension()
  FROM PUBLIC;

COMMIT;
