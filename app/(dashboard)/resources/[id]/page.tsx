import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { ResourceDetail } from "@/components/resources/resource-detail";

type ResourcePageProps = {
  params: Promise<{ id: string }>;
};

const getResourceDetails = cache((id: string) =>
  query(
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
  ),
);

export async function generateMetadata({
  params,
}: ResourcePageProps): Promise<Metadata> {
  const { id } = await params;
  const { user } = await getUser();
  if (!user) {
    return { title: "Resource | CampusConnect" };
  }

  const result = await getResourceDetails(id);
  const resource = result.rows[0];
  if (!resource) {
    return { title: "Resource not found | CampusConnect" };
  }

  return {
    title: `${resource.title} | CampusConnect`,
    description:
      resource.description || "Shared study material from your campus.",
  };
}

export default async function ResourceDetailPage({
  params,
}: ResourcePageProps) {
  const { id } = await params;

  const { user } = await getUser();
  if (!user) {
    redirect("/auth/login");
  }

  const resourceResult = await getResourceDetails(id);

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
      p.semester as profile_semester,
      p.branch as profile_branch
    FROM resources r
    LEFT JOIN profiles p ON r.uploaded_by = p.id
    WHERE r.id = $1`,
    [id]
  );

  resource = updatedResult.rows[0] || resource;

  // Fetch ratings
  const ratingsResult = await query(
    `SELECT
      ra.*,
      p.name,
      p.profile_picture
    FROM ratings ra
    LEFT JOIN profiles p ON ra.user_id = p.id
    WHERE ra.resource_id = $1
    ORDER BY ra.created_at DESC`,
    [id]
  );

  const ratings = ratingsResult.rows;

  // Check if current user has rated
  const userRating = ratings?.find((r) => r.user_id === user.id);

  return (
    <ResourceDetail
      resource={resource}
      ratings={ratings || []}
      userRating={userRating}
      userId={user.id}
    />
  );
}
