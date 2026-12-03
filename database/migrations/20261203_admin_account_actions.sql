\set ON_ERROR_STOP on
\getenv DB_ADMIN_ACTIONS_PASSWORD DB_ADMIN_ACTIONS_PASSWORD
\getenv DB_OWNER POSTGRES_USER

SELECT length(:'DB_ADMIN_ACTIONS_PASSWORD') >= 32 AS admin_actions_password_ok \gset
\if :admin_actions_password_ok
\else
\echo DB_ADMIN_ACTIONS_PASSWORD must contain at least 32 characters
\quit 1
\endif

BEGIN;

SELECT 'CREATE ROLE campusconnect_admin_actions NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_admin_actions')
\gexec
SELECT format(
  'CREATE ROLE campusconnect_admin_actions_login LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD %L',
  :'DB_ADMIN_ACTIONS_PASSWORD'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campusconnect_admin_actions_login')
\gexec

ALTER ROLE campusconnect_admin_actions_login
  PASSWORD :'DB_ADMIN_ACTIONS_PASSWORD';

DO $admin_action_role_attributes$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_roles
    WHERE rolname = 'campusconnect_admin_actions'
      AND NOT rolsuper
      AND NOT rolcanlogin
      AND NOT rolinherit
      AND NOT rolcreatedb
      AND NOT rolcreaterole
      AND NOT rolreplication
      AND NOT rolbypassrls
  ) THEN
    RAISE EXCEPTION 'campusconnect_admin_actions has unexpected role attributes';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_roles
    WHERE rolname = 'campusconnect_admin_actions_login'
      AND NOT rolsuper
      AND rolcanlogin
      AND rolinherit
      AND NOT rolcreatedb
      AND NOT rolcreaterole
      AND NOT rolreplication
      AND NOT rolbypassrls
  ) THEN
    RAISE EXCEPTION 'campusconnect_admin_actions_login has unexpected role attributes';
  END IF;
END;
$admin_action_role_attributes$;

GRANT campusconnect_admin_actions TO campusconnect_admin_actions_login;
SELECT format('GRANT CONNECT ON DATABASE %I TO campusconnect_admin_actions', current_database())
\gexec
GRANT USAGE ON SCHEMA auth TO campusconnect_admin_actions;
REVOKE campusconnect_app, campusconnect_cron, campusconnect_backup
  FROM campusconnect_admin_actions_login;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public, auth
  FROM campusconnect_admin_actions, campusconnect_admin_actions_login;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public, auth
  FROM campusconnect_admin_actions, campusconnect_admin_actions_login;
REVOKE CREATE ON SCHEMA public, auth
  FROM PUBLIC, campusconnect_app, campusconnect_app_login,
       campusconnect_cron, campusconnect_cron_login,
       campusconnect_backup, campusconnect_backup_login,
       campusconnect_admin_actions, campusconnect_admin_actions_login;

REVOKE INSERT, DELETE, UPDATE ON public.profiles
  FROM PUBLIC, campusconnect_app, campusconnect_app_login;
REVOKE UPDATE (role) ON public.profiles
  FROM PUBLIC, campusconnect_app, campusconnect_app_login;
GRANT UPDATE (name, roll_number, semester, branch, profile_picture, last_login, updated_at)
  ON public.profiles TO campusconnect_app;

CREATE TABLE IF NOT EXISTS auth.account_access (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  suspended_at TIMESTAMPTZ,
  suspended_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  suspension_reason TEXT,
  CONSTRAINT account_access_suspension_state CHECK (
    (suspended_at IS NULL AND suspended_by IS NULL AND suspension_reason IS NULL)
    OR (
      suspended_at IS NOT NULL
      AND suspension_reason IS NOT NULL
      AND length(btrim(suspension_reason)) BETWEEN 1 AND 500
    )
  )
);

REVOKE ALL ON TABLE auth.account_access FROM PUBLIC;
REVOKE ALL ON TABLE auth.account_access
  FROM campusconnect_app, campusconnect_cron, campusconnect_backup,
       campusconnect_admin_actions, campusconnect_app_login,
       campusconnect_cron_login, campusconnect_backup_login,
       campusconnect_admin_actions_login;
GRANT SELECT ON TABLE auth.account_access TO campusconnect_app, campusconnect_backup;
REVOKE ALL ON TABLE auth.sessions
  FROM campusconnect_admin_actions, campusconnect_admin_actions_login;
REVOKE ALL ON TABLE public.profiles
  FROM campusconnect_admin_actions, campusconnect_admin_actions_login;
REVOKE ALL ON TABLE public.security_audit_log
  FROM campusconnect_admin_actions, campusconnect_admin_actions_login;

CREATE OR REPLACE FUNCTION auth.admin_manage_user(
  p_actor_id UUID,
  p_target_id UUID,
  p_action TEXT,
  p_role TEXT,
  p_reason TEXT
)
RETURNS TABLE(result_code TEXT, account_role TEXT, is_suspended BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
  v_actor_role TEXT;
  v_actor_suspended BOOLEAN;
  v_actor_usable BOOLEAN;
  v_target_role TEXT;
  v_previous_role TEXT;
  v_target_suspended BOOLEAN;
  v_previous_suspended BOOLEAN;
  v_target_usable_admin BOOLEAN;
  v_other_usable_admins INTEGER;
  v_changed BOOLEAN := FALSE;
BEGIN
  IF p_action IS NULL
     OR p_action NOT IN ('change_role', 'suspend', 'restore')
     OR p_reason IS NULL
     OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500
     OR (p_action = 'change_role' AND (
       p_role IS NULL OR p_role NOT IN ('student', 'moderator', 'admin')
     ))
     OR (p_action <> 'change_role' AND p_role IS NOT NULL) THEN
    RETURN QUERY SELECT 'invalid_request'::TEXT, NULL::TEXT, FALSE;
    RETURN;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('campusconnect:admin-account-actions')::BIGINT
  );

  SELECT
    p.role,
    COALESCE(a.suspended_at IS NOT NULL, FALSE),
    u.email_confirmed_at IS NOT NULL
      AND u.encrypted_password LIKE '$argon2id$%'
  INTO v_actor_role, v_actor_suspended, v_actor_usable
  FROM public.profiles AS p
  JOIN auth.users AS u ON u.id = p.id
  LEFT JOIN auth.account_access AS a ON a.user_id = p.id
  WHERE p.id = p_actor_id
  FOR UPDATE OF p, u;

  IF v_actor_role IS DISTINCT FROM 'admin'
     OR v_actor_suspended
     OR NOT COALESCE(v_actor_usable, FALSE) THEN
    RETURN QUERY SELECT 'forbidden'::TEXT, NULL::TEXT, FALSE;
    RETURN;
  END IF;

  SELECT
    p.role,
    COALESCE(a.suspended_at IS NOT NULL, FALSE),
    (
      u.email_confirmed_at IS NOT NULL
      AND u.encrypted_password LIKE '$argon2id$%'
    )
  INTO v_target_role, v_target_suspended, v_target_usable_admin
  FROM public.profiles AS p
  JOIN auth.users AS u ON u.id = p.id
  LEFT JOIN auth.account_access AS a ON a.user_id = p.id
  WHERE p.id = p_target_id
  FOR UPDATE OF p, u;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'not_found'::TEXT, NULL::TEXT, FALSE;
    RETURN;
  END IF;

  v_target_usable_admin :=
    v_target_role = 'admin'
    AND v_target_usable_admin
    AND NOT v_target_suspended;
  v_previous_role := v_target_role;
  v_previous_suspended := v_target_suspended;

  IF p_actor_id = p_target_id
     AND (
       p_action = 'suspend'
       OR (p_action = 'change_role' AND p_role <> 'admin')
     ) THEN
    RETURN QUERY SELECT 'self_action'::TEXT, v_target_role, v_target_suspended;
    RETURN;
  END IF;

  IF v_target_usable_admin
     AND (
       (p_action = 'change_role' AND p_role <> 'admin')
       OR (p_action = 'suspend' AND NOT v_target_suspended)
     ) THEN
    SELECT COUNT(*)::INTEGER
    INTO v_other_usable_admins
    FROM public.profiles AS p
    JOIN auth.users AS u ON u.id = p.id
    LEFT JOIN auth.account_access AS a ON a.user_id = p.id
    WHERE p.role = 'admin'
      AND p.id <> p_target_id
      AND u.email_confirmed_at IS NOT NULL
      AND u.encrypted_password LIKE '$argon2id$%'
      AND a.suspended_at IS NULL;

    IF v_other_usable_admins = 0 THEN
      RETURN QUERY SELECT 'last_admin'::TEXT, v_target_role, v_target_suspended;
      RETURN;
    END IF;
  END IF;

  IF p_action = 'change_role' THEN
    IF v_target_role IS DISTINCT FROM p_role THEN
      UPDATE public.profiles
      SET role = p_role, updated_at = pg_catalog.clock_timestamp()
      WHERE id = p_target_id;
      v_target_role := p_role;
      v_changed := TRUE;
    END IF;
  ELSIF p_action = 'suspend' THEN
    IF NOT v_target_suspended THEN
      INSERT INTO auth.account_access (
        user_id, suspended_at, suspended_by, suspension_reason
      )
      VALUES (
        p_target_id, pg_catalog.clock_timestamp(), p_actor_id, btrim(p_reason)
      )
      ON CONFLICT (user_id) DO UPDATE
        SET suspended_at = EXCLUDED.suspended_at,
            suspended_by = EXCLUDED.suspended_by,
            suspension_reason = EXCLUDED.suspension_reason;

      DELETE FROM auth.sessions WHERE user_id = p_target_id;
      v_target_suspended := TRUE;
      v_changed := TRUE;
    END IF;
  ELSIF p_action = 'restore' THEN
    IF v_target_suspended THEN
      UPDATE auth.account_access
      SET suspended_at = NULL,
          suspended_by = NULL,
          suspension_reason = NULL
      WHERE user_id = p_target_id;
      v_target_suspended := FALSE;
      v_changed := TRUE;
    END IF;
  END IF;

  INSERT INTO public.security_audit_log (
    event_type, severity, user_id, metadata, message, created_at
  )
  VALUES (
    'admin_action',
    'medium',
    p_actor_id,
    pg_catalog.jsonb_build_object(
      'action', p_action,
      'targetUserId', p_target_id,
      'reason', btrim(p_reason),
      'previousRole', v_previous_role,
      'role', v_target_role,
      'previousSuspended', v_previous_suspended,
      'suspended', v_target_suspended,
      'changed', v_changed
    ),
    'Administrator changed user access',
    pg_catalog.clock_timestamp()
  );

  RETURN QUERY SELECT
    CASE WHEN v_changed THEN 'updated' ELSE 'unchanged' END::TEXT,
    v_target_role,
    v_target_suspended;
END;
$function$;

ALTER FUNCTION auth.admin_manage_user(UUID, UUID, TEXT, TEXT, TEXT)
  OWNER TO :"DB_OWNER";

REVOKE ALL ON FUNCTION auth.admin_manage_user(UUID, UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, campusconnect_app, campusconnect_cron, campusconnect_backup,
       campusconnect_app_login, campusconnect_cron_login,
       campusconnect_backup_login, campusconnect_admin_actions_login;
GRANT EXECUTE ON FUNCTION auth.admin_manage_user(UUID, UUID, TEXT, TEXT, TEXT)
  TO campusconnect_admin_actions;

COMMIT;
