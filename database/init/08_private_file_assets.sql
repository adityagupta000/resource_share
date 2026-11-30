-- Private upload inventory. Existing upload references are migrated separately
-- with scripts/migrate-private-uploads.js after a verified file backup.
BEGIN;

CREATE TABLE IF NOT EXISTS public.file_assets (
  id UUID PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('resource', 'lost_item', 'profile')),
  storage_key TEXT NOT NULL UNIQUE,
  legacy_reference TEXT,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256 CHAR(64) NOT NULL,
  status TEXT NOT NULL DEFAULT 'temporary'
    CHECK (status IN ('temporary', 'active', 'pending_deletion')),
  resource_id UUID REFERENCES public.resources(id) ON DELETE SET NULL,
  lost_item_id UUID REFERENCES public.lost_items(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  CHECK (
    (purpose = 'resource' AND lost_item_id IS NULL) OR
    (purpose = 'lost_item' AND resource_id IS NULL) OR
    (purpose = 'profile' AND resource_id IS NULL AND lost_item_id IS NULL)
  )
);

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

CREATE INDEX IF NOT EXISTS idx_file_assets_owner_status
  ON public.file_assets(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_file_assets_expired_temporary
  ON public.file_assets(expires_at)
  WHERE status = 'temporary';
CREATE INDEX IF NOT EXISTS idx_file_assets_pending_deletion
  ON public.file_assets(created_at)
  WHERE status = 'pending_deletion';
CREATE UNIQUE INDEX IF NOT EXISTS idx_file_assets_resource
  ON public.file_assets(resource_id)
  WHERE resource_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_file_assets_lost_item
  ON public.file_assets(lost_item_id)
  WHERE lost_item_id IS NOT NULL;

ALTER TABLE public.file_assets ENABLE ROW LEVEL SECURITY;

COMMIT;
