import { notFound } from "next/navigation";
import { query } from "@/lib/database/client";
import { ResourcePreview } from "@/components/resources/resource-preview";
import { getUser } from "@/lib/auth/server";
import { previewResources } from "@/lib/preview/fixtures";

export default async function ResourcePreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { user } = await getUser();
  if (!user) notFound();

  const resource = user.isPreview
    ? previewResources.find((item) => item.id === id)
    : (
        await query(
    `SELECT
      r.*,
      p.id as profile_id,
      p.name as profile_name,
      p.profile_picture,
      p.semester as profile_semester,
      p.branch as profile_branch
    FROM resources r
    LEFT JOIN profiles p ON r.uploaded_by = p.id
    WHERE r.id = $1`,
    [id],
        )
      ).rows[0];

  if (!resource) {
    notFound();
  }

  const previewUrl = user.isPreview
    ? resource.file_url
    : `/api/resources/${resource.id}/preview`;

  return (
    <ResourcePreview
      resource={resource}
      previewUrl={previewUrl}
      isPreview={user.isPreview === true}
    />
  );
}
