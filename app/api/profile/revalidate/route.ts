import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { withAuthenticatedRateLimit } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { getSafeErrorCategory, logSafeError } from "@/lib/logger";

async function handlePOST(request: NextRequest) {
  try {
    const rateLimit = await withAuthenticatedRateLimit(
      request,
      "profile-cache-revalidate",
      10,
    );
    if (!rateLimit.success) {
      return rateLimit.response!;
    }

    // Revalidate paths that display profile data
    revalidatePath("/profile", "page");
    revalidatePath("/dashboard", "page");
    revalidatePath("/(dashboard)", "layout");

    return NextResponse.json({ success: true });
  } catch (error) {
    logSafeError("profile.cache_revalidation.failed", error, {
      operation: "revalidate_profile_cache",
      stage: "cache_revalidation",
      errorCategory: getSafeErrorCategory(error),
    });
    return NextResponse.json(
      { error: "Failed to revalidate cache" },
      { status: 500 }
    );
  }
}

export const POST = withCSRFProtection(handlePOST);
