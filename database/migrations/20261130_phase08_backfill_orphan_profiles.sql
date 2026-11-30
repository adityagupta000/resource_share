-- Authenticated users must have a public profile because private file assets,
-- resources, and other user-owned records reference public.profiles(id).
-- Restore profiles for accounts created before the auth-user trigger was active.
BEGIN;

INSERT INTO public.profiles (id, name, email)
SELECT
  u.id,
  COALESCE(
    NULLIF(LEFT(BTRIM(u.raw_user_meta_data ->> 'name'), 100), ''),
    'User'
  ),
  LOWER(BTRIM(u.email))
FROM auth.users AS u
LEFT JOIN public.profiles AS p ON p.id = u.id
WHERE p.id IS NULL
  AND NULLIF(BTRIM(u.email), '') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.profiles AS existing
    WHERE LOWER(existing.email) = LOWER(BTRIM(u.email))
  )
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  unresolved_count BIGINT;
BEGIN
  SELECT COUNT(*)
  INTO unresolved_count
  FROM auth.users AS u
  LEFT JOIN public.profiles AS p ON p.id = u.id
  WHERE p.id IS NULL
    AND NULLIF(BTRIM(u.email), '') IS NOT NULL;

  IF unresolved_count > 0 THEN
    RAISE EXCEPTION
      'Profile backfill left % authenticated users unresolved; resolve conflicting profile emails before retrying',
      unresolved_count;
  END IF;
END
$$;

COMMIT;
