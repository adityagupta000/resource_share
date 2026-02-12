import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ResourceDetail } from "@/components/resources/resource-detail";

export default async function ResourceDetailPage({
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

  // Fetch ratings
  const { data: ratings } = await supabase
    .from("ratings")
    .select("*, profiles(name, profile_picture)")
    .eq("resource_id", id)
    .order("created_at", { ascending: false });

  // Check if current user has rated
  const userRating = ratings?.find((r) => r.user_id === user?.id);

  return (
    <ResourceDetail
      resource={resource}
      ratings={ratings || []}
      userRating={userRating}
      userId={user?.id}
    />
  );
}
