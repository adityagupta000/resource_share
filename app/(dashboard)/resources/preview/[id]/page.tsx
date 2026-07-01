import { notFound } from "next/navigation";
import { getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { ResourcePreview } from "@/components/resources/resource-preview";

export default async function ResourcePreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const { user } = await getUser();

  // Fetch resource with uploader profile
  const resourceResult = await query(
    `SELECT
      r.*,
      p.id as profile_id,
      p.name as profile_name,
      p.profile_picture,
      p.semester,
      p.branch
    FROM resources r
    LEFT JOIN profiles p ON r.uploaded_by = p.id
    WHERE r.id = $1`,
    [id]
  );

  let resource = resourceResult.rows[0];

  if (!resource) {
    notFound();
  }

  // Increment view count
  await query(
    `UPDATE resources SET views = views + 1 WHERE id = $1`,
    [id]
  );

  // ✅ CRITICAL FIX: Fetch updated resource to get incremented view count
  const updatedResult = await query(
    `SELECT
      r.*,
      p.id as profile_id,
      p.name as profile_name,
      p.profile_picture,
      p.semester,
      p.branch
    FROM resources r
    LEFT JOIN profiles p ON r.uploaded_by = p.id
    WHERE r.id = $1`,
    [id]
  );

  resource = updatedResult.rows[0] || resource;

  const previewUrl = `/api/resources/${resource.id}/preview`;

  return (
    <ResourcePreview
      resource={resource}
      userId={user?.id}
      previewUrl={previewUrl}
    />
  );
}
