import { query } from "@/lib/database/client";

export interface PrivateFileAsset {
  id: string;
  owner_id: string | null;
  purpose: "resource" | "lost_item" | "profile";
  storage_key: string;
  original_name: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  status: "temporary" | "active" | "pending_deletion";
  resource_id: string | null;
  lost_item_id: string | null;
}

const FILE_REFERENCE = /^\/api\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function getFileIdFromReference(reference: string | null): string | null {
  if (!reference) {
    return null;
  }
  return FILE_REFERENCE.exec(reference)?.[1] ?? null;
}

export async function getAccessibleFileAsset(
  fileId: string,
  userId: string,
): Promise<PrivateFileAsset | null> {
  const result = await query<PrivateFileAsset>(
    `SELECT f.id, f.owner_id, f.purpose, f.storage_key, f.original_name,
            f.content_type, f.size_bytes, f.sha256, f.status,
            f.resource_id, f.lost_item_id
     FROM public.file_assets f
     WHERE f.id = $1
       AND (
         (f.status = 'temporary' AND f.owner_id = $2 AND f.expires_at > NOW())
         OR
         (f.status = 'active' AND (
           (f.purpose = 'resource' AND f.resource_id IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM public.resources r
               WHERE r.id = f.resource_id
                 AND r.file_url = ('/api/files/' || f.id::text)
             ))
           OR
           (f.purpose = 'lost_item' AND f.lost_item_id IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM public.lost_items li
               WHERE li.id = f.lost_item_id
                 AND li.item_image_url = ('/api/files/' || f.id::text)
                 AND (
                   li.expires_at IS NULL
                   OR li.expires_at > NOW()
                   OR li.user_id = $2
                 )
             ))
           OR
           (f.purpose = 'profile' AND EXISTS (
             SELECT 1 FROM public.profiles p
             WHERE p.id = f.owner_id
               AND p.profile_picture = ('/api/files/' || f.id::text)
           ))
         ))
       )`,
    [fileId, userId],
  );
  return result.rows[0] ?? null;
}

export async function getResourceFileAsset(
  fileId: string,
  resourceId: string,
): Promise<PrivateFileAsset | null> {
  const result = await query<PrivateFileAsset>(
    `SELECT id, owner_id, purpose, storage_key, original_name, content_type,
            size_bytes, sha256, status, resource_id, lost_item_id
     FROM public.file_assets f
     WHERE f.id = $1 AND f.resource_id = $2 AND f.purpose = 'resource' AND f.status = 'active'
       AND EXISTS (
         SELECT 1 FROM public.resources r
         WHERE r.id = f.resource_id
           AND r.file_url = ('/api/files/' || f.id::text)
       )`,
    [fileId, resourceId],
  );
  return result.rows[0] ?? null;
}

