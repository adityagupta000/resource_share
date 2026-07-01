-- ============================================
-- Seed Default Admin User
-- Creates initial admin account if ADMIN_EMAIL is set
-- ============================================

DO $$
DECLARE
  admin_email TEXT := COALESCE(current_setting('app.admin_email', true), 'admin@example.edu');
  admin_password TEXT := COALESCE(current_setting('app.admin_password', true), 'changeme');
  admin_name TEXT := COALESCE(current_setting('app.admin_name', true), 'System Administrator');
  admin_user_id UUID;
  encrypted_pw TEXT;
BEGIN
  -- Check if admin user already exists
  SELECT id INTO admin_user_id
  FROM auth.users
  WHERE LOWER(email) = LOWER(admin_email);

  IF admin_user_id IS NULL THEN
    -- Note: The actual password hashing will be done by the application on first startup
    -- This is a placeholder that will be replaced by the install script

    -- Create auth user (password will be hashed by application)
    INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data)
    VALUES (
      gen_random_uuid(),
      LOWER(TRIM(admin_email)),
      '$2b$14$PLACEHOLDER_WILL_BE_REPLACED_BY_APPLICATION',  -- Placeholder
      NOW(),  -- Email pre-confirmed for admin
      jsonb_build_object(
        'name', admin_name,
        'role', 'admin'
      )
    )
    RETURNING id INTO admin_user_id;

    -- Create profile
    INSERT INTO public.profiles (id, name, email, role, created_at, last_login, updated_at)
    VALUES (
      admin_user_id,
      admin_name,
      LOWER(TRIM(admin_email)),
      'admin',
      NOW(),
      NOW(),
      NOW()
    );

    RAISE NOTICE 'Created admin user: % (ID: %)', admin_email, admin_user_id;
    RAISE NOTICE 'IMPORTANT: Change the admin password immediately after first login!';
  ELSE
    RAISE NOTICE 'Admin user already exists: % (ID: %)', admin_email, admin_user_id;
  END IF;

EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'Could not create admin user: %', SQLERRM;
END$$;
