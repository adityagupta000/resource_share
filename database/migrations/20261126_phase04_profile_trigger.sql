-- Count conflicting identities before repair.
DO $$
DECLARE
  orphan_count integer;
  conflicting_count integer;
BEGIN
  SELECT count(*) INTO orphan_count
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE p.id IS NULL;

  SELECT count(*) INTO conflicting_count
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE u.email IS DISTINCT FROM p.email;

  RAISE NOTICE 'Phase 04 pre-repair: % orphan users, % conflicting identities',
    orphan_count, conflicting_count;
END
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, name, email, roll_number, semester, branch)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'name', 'User'),
    LOWER(TRIM(NEW.email)),
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'roll_number'), ''),
    (NEW.raw_user_meta_data ->> 'semester')::INTEGER,
    NEW.raw_user_meta_data ->> 'branch'
  )
  ON CONFLICT (id) DO UPDATE SET
    last_login = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();
