import { cache } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { performance } from "node:perf_hooks";
import { getUser } from "@/lib/auth/server";
import {
  query,
  type QueryTelemetryContext,
} from "@/lib/database/client";
import { ResourceDetail } from "@/components/resources/resource-detail";
import { isSafeRequestId, logger } from "@/lib/logger";
import {
  previewRatings,
  previewResources,
} from "@/lib/preview/fixtures";

type ResourcePageProps = {
  params: Promise<{ id: string }>;
};

const getResourceDetails = cache(
  (id: string, requestId?: string) => {
    const queryText = `SELECT
      r.*,
      p.id as profile_id,
      p.name as profile_name,
      p.profile_picture,
      p.semester as profile_semester,
      p.branch as profile_branch
    FROM resources r
    LEFT JOIN profiles p ON r.uploaded_by = p.id
    WHERE r.id = $1`;
    const telemetry: QueryTelemetryContext | undefined = requestId
      ? {
          requestId,
          route: "resource_detail",
          label: "resource_detail",
        }
      : undefined;
    return telemetry
      ? query(queryText, [id], telemetry)
      : query(queryText, [id]);
  },
);

export async function generateMetadata({
  params,
}: ResourcePageProps): Promise<Metadata> {
  const { id } = await params;
  const requestHeaders = await headers();
  const requestId = requestHeaders.get("x-request-id");
  const telemetryRequestId =
    requestHeaders.get("x-telemetry-route") === "resource_detail" &&
    isSafeRequestId(requestId)
      ? requestId
      : undefined;
  const { user } = telemetryRequestId
    ? await getUser(telemetryRequestId, "resource_detail")
    : await getUser();
  if (!user) {
    return { title: "Resource | CampusConnect" };
  }

  const resource = user.isPreview
    ? previewResources.find((item) => item.id === id)
    : (await getResourceDetails(id, telemetryRequestId)).rows[0];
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
  const requestHeaders = await headers();
  const requestId = requestHeaders.get("x-request-id");
  const telemetryRequestId =
    requestHeaders.get("x-telemetry-route") === "resource_detail" &&
    isSafeRequestId(requestId)
      ? requestId
      : undefined;
  const startedAt = performance.now();

  const { user } = telemetryRequestId
    ? await getUser(telemetryRequestId, "resource_detail")
    : await getUser();
  if (!user) {
    redirect("/auth/login");
  }

  const resource = user.isPreview
    ? previewResources.find((item) => item.id === id)
    : (await getResourceDetails(id, telemetryRequestId)).rows[0];

  if (!resource) {
    notFound();
  }

  // Fetch ratings
  const ratingsQuery = `SELECT
      ra.*,
      p.name,
      p.profile_picture
    FROM ratings ra
    LEFT JOIN profiles p ON ra.user_id = p.id
    WHERE ra.resource_id = $1
    ORDER BY ra.created_at DESC`;
  const ratingsTelemetry: QueryTelemetryContext | undefined =
    telemetryRequestId
      ? {
          requestId: telemetryRequestId,
          route: "resource_detail",
          label: "resource_ratings",
        }
      : undefined;
  const ratings = user.isPreview
    ? previewRatings.filter((rating) => rating.resource_id === id)
    : (
        ratingsTelemetry
          ? await query(ratingsQuery, [id], ratingsTelemetry)
          : await query(ratingsQuery, [id])
      ).rows;
  if (telemetryRequestId) {
    logger.info("performance.resource_detail.page_complete", {
      requestId: telemetryRequestId,
      route: "resource_detail",
      serverElapsedMs: Number((performance.now() - startedAt).toFixed(3)),
      queryCount: 2,
      ratingCount: ratings.length,
      uploaderPresent: resource.uploaded_by !== null,
    });
  }

  // Check if current user has rated
  const userRating = ratings?.find((r) => r.user_id === user.id);

  return (
    <ResourceDetail
      resource={resource}
      ratings={ratings || []}
      userRating={userRating}
      userId={user.id}
      isPreview={user.isPreview === true}
    />
  );
}
