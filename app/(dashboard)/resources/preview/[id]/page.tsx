import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ResourcePreview } from "@/components/resources/resource-preview";

export default async function ResourcePreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Fetch resource with uploader profile
  let { data: resource } = await supabase
    .from("resources")
    .select("*, profiles(id, name, profile_picture, semester, branch)")
    .eq("id", id)
    .single();

  if (!resource) {
    notFound();
  }

  // Increment view count
  await supabase
    .from("resources")
    .update({ views: resource.views + 1 })
    .eq("id", id);

  // ✅ CRITICAL FIX: Fetch updated resource to get incremented view count
  const { data: updatedResource } = await supabase
    .from("resources")
    .select("*, profiles(id, name, profile_picture, semester, branch)")
    .eq("id", id)
    .single();

  resource = updatedResource || resource;

  const previewUrl = `/api/resources/${resource.id}/preview`;

  return (
    <ResourcePreview
      resource={resource}
      userId={user?.id}
      previewUrl={previewUrl}
    />
  );
}
