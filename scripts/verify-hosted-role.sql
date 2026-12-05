\set ON_ERROR_STOP on

DO $verify$
DECLARE
  role_is_restricted BOOLEAN;
  stub_returns_null BOOLEAN;
BEGIN
  IF current_user NOT IN (
    'campusconnect_app_login',
    'campusconnect_cron_login',
    'campusconnect_backup_login',
    'campusconnect_admin_actions_login'
  ) THEN
    RAISE EXCEPTION 'Unexpected connected role: %', current_user;
  END IF;

  SELECT NOT rolsuper
      AND NOT rolbypassrls
      AND NOT rolcreatedb
      AND NOT rolcreaterole
      AND NOT rolreplication
  INTO role_is_restricted
  FROM pg_roles
  WHERE rolname = current_user;

  IF role_is_restricted IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Role % has an unexpected elevated attribute', current_user;
  END IF;

  IF current_user = 'campusconnect_app_login' THEN
    SELECT auth.uid() IS NULL INTO stub_returns_null;
    IF stub_returns_null IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'auth.uid() is expected to be a NULL stub';
    END IF;

    IF NOT has_table_privilege(current_user, 'public.profiles', 'SELECT')
       OR has_column_privilege(current_user, 'public.profiles', 'role', 'UPDATE')
       OR NOT has_table_privilege(current_user, 'auth.account_access', 'SELECT')
       OR has_table_privilege(current_user, 'auth.account_access', 'INSERT')
       OR has_table_privilege(current_user, 'auth.account_access', 'UPDATE')
       OR has_table_privilege(current_user, 'auth.account_access', 'DELETE')
       OR has_function_privilege(
         current_user,
         'auth.admin_manage_user(uuid,uuid,text,text,text)',
         'EXECUTE'
       ) THEN
      RAISE EXCEPTION 'Application profile privileges are incorrect';
    END IF;

    BEGIN
      UPDATE public.profiles SET role = 'admin' WHERE FALSE;
      RAISE EXCEPTION 'Application role unexpectedly updated profiles.role';
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;

    BEGIN
      UPDATE auth.account_access SET suspended_at = NOW() WHERE FALSE;
      RAISE EXCEPTION 'Application role unexpectedly updated account access';
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;

    BEGIN
      PERFORM auth.admin_manage_user(
        gen_random_uuid(), gen_random_uuid(), 'suspend', NULL, 'role verification'
      );
      RAISE EXCEPTION 'Application role unexpectedly invoked admin action function';
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;

    BEGIN
      EXECUTE 'CREATE ROLE campusconnect_phase2_forbidden';
      RAISE EXCEPTION 'Application role unexpectedly created a database role';
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;

  ELSIF current_user = 'campusconnect_cron_login' THEN
    IF NOT has_table_privilege(current_user, 'public.resources', 'SELECT')
       OR NOT has_table_privilege(current_user, 'public.lost_items', 'SELECT')
       OR NOT has_table_privilege(current_user, 'public.file_assets', 'UPDATE')
       OR NOT has_table_privilege(current_user, 'public.file_assets', 'DELETE')
       OR has_table_privilege(current_user, 'public.resources', 'UPDATE')
       OR has_table_privilege(current_user, 'public.profiles', 'SELECT')
       OR has_table_privilege(current_user, 'auth.sessions', 'SELECT')
       OR has_table_privilege(current_user, 'auth.sessions', 'DELETE')
       OR has_table_privilege(current_user, 'auth.users', 'SELECT')
       OR NOT has_function_privilege(
         current_user,
         'auth.cleanup_expired_sessions()',
         'EXECUTE'
       )
       OR NOT has_function_privilege(
         current_user,
         'public.cleanup_expired_items()',
         'EXECUTE'
       ) THEN
      RAISE EXCEPTION 'Cleanup role privileges are incorrect';
    END IF;

    BEGIN
      UPDATE public.resources SET title = title WHERE FALSE;
      RAISE EXCEPTION 'Cleanup role unexpectedly updated resources';
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;

    BEGIN
      PERFORM count(*) FROM public.profiles;
      RAISE EXCEPTION 'Cleanup role unexpectedly read profiles';
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;

    PERFORM public.cleanup_expired_items();

  ELSIF current_user = 'campusconnect_backup_login' THEN
    SELECT auth.uid() IS NULL INTO stub_returns_null;
    IF stub_returns_null IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'auth.uid() is expected to be a NULL stub';
    END IF;

    IF NOT has_table_privilege(current_user, 'public.profiles', 'SELECT')
       OR has_table_privilege(current_user, 'public.profiles', 'UPDATE')
       OR has_table_privilege(current_user, 'auth.users', 'INSERT')
       OR has_function_privilege(
         current_user,
         'public.cleanup_expired_items()',
         'EXECUTE'
       ) THEN
      RAISE EXCEPTION 'Backup role privileges are incorrect';
    END IF;

    BEGIN
      UPDATE public.profiles SET name = name WHERE FALSE;
      RAISE EXCEPTION 'Backup role unexpectedly updated profiles';
    EXCEPTION WHEN insufficient_privilege THEN
      NULL;
    END;

  ELSIF current_user = 'campusconnect_admin_actions_login' THEN
    IF NOT has_schema_privilege(current_user, 'auth', 'USAGE')
       OR NOT has_function_privilege(
         current_user,
         'auth.admin_manage_user(uuid,uuid,text,text,text)',
         'EXECUTE'
       )
       OR has_table_privilege(current_user, 'public.profiles', 'UPDATE')
       OR has_column_privilege(current_user, 'public.profiles', 'role', 'UPDATE')
       OR has_table_privilege(current_user, 'auth.account_access', 'SELECT')
       OR has_table_privilege(current_user, 'auth.account_access', 'UPDATE')
       OR has_table_privilege(current_user, 'public.security_audit_log', 'INSERT')
       OR has_table_privilege(current_user, 'auth.sessions', 'DELETE') THEN
      RAISE EXCEPTION 'Admin-action role privileges are incorrect';
    END IF;

    IF (
      SELECT result_code
      FROM auth.admin_manage_user(
        gen_random_uuid(), gen_random_uuid(), 'suspend', NULL, 'role verification'
      )
    ) <> 'forbidden' THEN
      RAISE EXCEPTION 'Admin-action function did not reject an unknown actor';
    END IF;
  END IF;
END
$verify$;

SELECT CASE
  WHEN current_user = 'campusconnect_cron_login'
    THEN format('PASS role %s: restricted table grants and scoped cleanup functions', current_user)
  WHEN current_user = 'campusconnect_admin_actions_login'
    THEN format('PASS role %s: dedicated function-only access', current_user)
  ELSE format('PASS role %s: restricted grants and auth.uid() NULL stub', current_user)
END;
