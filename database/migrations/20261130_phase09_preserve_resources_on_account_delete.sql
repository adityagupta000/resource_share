BEGIN;

ALTER TABLE public.resources
  ALTER COLUMN uploaded_by DROP NOT NULL;
ALTER TABLE public.resources
  DROP CONSTRAINT IF EXISTS resources_uploaded_by_fkey;
ALTER TABLE public.resources
  ADD CONSTRAINT resources_uploaded_by_fkey
  FOREIGN KEY (uploaded_by)
  REFERENCES public.profiles(id)
  ON DELETE SET NULL;

ALTER TABLE public.file_assets
  ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.file_assets
  DROP CONSTRAINT IF EXISTS file_assets_owner_id_fkey;
ALTER TABLE public.file_assets
  ADD CONSTRAINT file_assets_owner_id_fkey
  FOREIGN KEY (owner_id)
  REFERENCES public.profiles(id)
  ON DELETE SET NULL;

ALTER TABLE public.security_audit_log
  DROP CONSTRAINT IF EXISTS security_audit_log_user_id_fkey;
ALTER TABLE public.security_audit_log
  ADD CONSTRAINT security_audit_log_user_id_fkey
  FOREIGN KEY (user_id)
  REFERENCES auth.users(id)
  ON DELETE CASCADE;

DELETE FROM public.lost_items_archive AS archived
WHERE NOT EXISTS (
  SELECT 1
  FROM auth.users AS users
  WHERE users.id = archived.user_id
);
ALTER TABLE public.lost_items_archive
  DROP CONSTRAINT IF EXISTS lost_items_archive_user_id_fkey;
ALTER TABLE public.lost_items_archive
  ADD CONSTRAINT lost_items_archive_user_id_fkey
  FOREIGN KEY (user_id)
  REFERENCES auth.users(id)
  ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION public.queue_user_files_for_deletion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE public.file_assets
  SET status = 'pending_deletion', expires_at = NULL
  WHERE owner_id = OLD.id
    AND resource_id IS NULL
    AND status <> 'pending_deletion';

  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS queue_user_files_for_deletion ON public.profiles;
CREATE TRIGGER queue_user_files_for_deletion
  BEFORE DELETE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.queue_user_files_for_deletion();

COMMIT;
