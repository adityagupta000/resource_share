import { type NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/database/client";
import { withAccountRateLimit, withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { validateUUID } from "@/lib/authorization";
import { createRatingSchema, updateRatingSchema } from "@/lib/validation";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

type RatingResourceAccessError = {
  status: 403 | 404;
  error: string;
};

async function getRatingResourceAccessError(
  resourceId: string,
  userId: string,
): Promise<RatingResourceAccessError | null> {
  const result = await query<{ uploaded_by: string | null }>(
    "SELECT uploaded_by FROM public.resources WHERE id = $1",
    [resourceId],
  );
  const resource = result.rows[0];

  if (!resource) {
    return { status: 404, error: "Resource not found" };
  }
  if (resource.uploaded_by === userId) {
    return { status: 403, error: "You cannot review your own resource" };
  }

  return null;
}

function accessErrorResponse(error: RatingResourceAccessError) {
  return NextResponse.json({ error: error.error }, { status: error.status });
}

// POST /api/resources/:id/ratings - Create rating (CSRF Protected)
const handlePOST = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const { id: resourceId } = await params;

    return withAuth(async (userId, req) => {
      try {
        validateUUID(resourceId);

        const parsed = createRatingSchema.safeParse({
          ...(await req.json()),
          resource_id: resourceId,
        });
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message || "Invalid rating" },
            { status: 400 }
          );
        }
        const { rating, comment } = parsed.data;

        const rateLimit = await withAccountRateLimit(
          userId,
          "resource-rating",
          10,
        );
        if (!rateLimit.success) {
          return rateLimit.response!;
        }

        const accessError = await getRatingResourceAccessError(
          resourceId,
          userId,
        );
        if (accessError) {
          return accessErrorResponse(accessError);
        }

        // Check if user already rated
        const existingRating = await query(
          "SELECT id FROM public.ratings WHERE resource_id = $1 AND user_id = $2",
          [resourceId, userId]
        );

        if (existingRating.rows.length > 0) {
          return NextResponse.json(
            { error: "You have already rated this resource" },
            { status: 409 }
          );
        }

        // Insert rating
        const result = await query(
          `INSERT INTO public.ratings (resource_id, user_id, rating, comment, created_at)
           SELECT resource.id, $2, $3, $4, NOW()
           FROM public.resources AS resource
           WHERE resource.id = $1
             AND resource.uploaded_by IS DISTINCT FROM $2
           RETURNING *`,
          [resourceId, userId, rating, comment || null]
        );

        if (result.rows.length === 0) {
          const currentAccessError = await getRatingResourceAccessError(
            resourceId,
            userId,
          );
          if (currentAccessError) {
            return accessErrorResponse(currentAccessError);
          }
          throw new Error("Rating insert was rejected by the resource check");
        }

        const avgResult = await query(
          "SELECT average_rating FROM public.resources WHERE id = $1",
          [resourceId],
        );

        revalidateTag(CACHE_TAGS.RESOURCES, {});
        revalidateTag(`resource-${resourceId}`, {});

        return NextResponse.json({
          success: true,
          rating: result.rows[0],
          average_rating: avgResult.rows[0]?.average_rating,
        });
      } catch (error) {
        logSafeError("resource.rating_create.failed", error, {
          operation: "create_rating",
          stage: "request_handler",
          errorCategory: getSafeErrorCategory(error),
        });
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "23505"
        ) {
          return NextResponse.json(
            { error: "You have already rated this resource" },
            { status: 409 },
          );
        }
        return NextResponse.json(
          { error: "Failed to submit rating" },
          { status: 500 }
        );
      }
    }, request);
  }
);

// PATCH /api/resources/:id/ratings - Update rating (CSRF Protected)
const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const { id: resourceId } = await params;

    return withAuth(async (userId, req) => {
      try {
        validateUUID(resourceId);

        const body = await req.json();
        const parsed = updateRatingSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { error: parsed.error.issues[0]?.message || "Invalid rating" },
            { status: 400 }
          );
        }
        const { rating, comment } = parsed.data;
        const ratingId =
          typeof body.ratingId === "string" ? body.ratingId : null;

        if (!ratingId) {
          return NextResponse.json(
            { error: "Rating ID required" },
            { status: 400 }
          );
        }
        try {
          validateUUID(ratingId);
        } catch {
          return NextResponse.json(
            { error: "Invalid rating ID" },
            { status: 400 },
          );
        }

        const rateLimit = await withAccountRateLimit(
          userId,
          "resource-rating",
          10,
        );
        if (!rateLimit.success) {
          return rateLimit.response!;
        }

        const accessError = await getRatingResourceAccessError(
          resourceId,
          userId,
        );
        if (accessError) {
          return accessErrorResponse(accessError);
        }

        // Update rating
        const result = await query(
          `UPDATE public.ratings AS current_rating
           SET rating = $1, comment = $2
           FROM public.resources AS resource
           WHERE current_rating.id = $3
             AND current_rating.user_id = $4
             AND current_rating.resource_id = $5
             AND resource.id = current_rating.resource_id
             AND resource.uploaded_by IS DISTINCT FROM $4
           RETURNING current_rating.*`,
          [rating, comment || null, ratingId, userId, resourceId]
        );

        if (result.rows.length === 0) {
          const currentAccessError = await getRatingResourceAccessError(
            resourceId,
            userId,
          );
          if (currentAccessError) {
            return accessErrorResponse(currentAccessError);
          }
          return NextResponse.json(
            { error: "Rating not found or access denied" },
            { status: 404 }
          );
        }

        const avgResult = await query(
          "SELECT average_rating FROM public.resources WHERE id = $1",
          [resourceId],
        );

        revalidateTag(CACHE_TAGS.RESOURCES, {});
        revalidateTag(`resource-${resourceId}`, {});

        return NextResponse.json({
          success: true,
          rating: result.rows[0],
          average_rating: avgResult.rows[0]?.average_rating,
        });
      } catch (error) {
        logSafeError("resource.rating_update.failed", error, {
          operation: "update_rating",
          stage: "request_handler",
          errorCategory: getSafeErrorCategory(error),
        });
        return NextResponse.json(
          { error: "Failed to update rating" },
          { status: 500 }
        );
      }
    }, request);
  }
);

export { handlePOST as POST, handlePATCH as PATCH };
