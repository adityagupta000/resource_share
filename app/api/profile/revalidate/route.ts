import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAuth, UnauthorizedError } from "@/lib/auth/middleware";
import { withCSRFProtection } from "@/lib/csrf.server";

async function handlePOST(request: NextRequest) {
  try {
    // Get the current user
    await requireAuth(request);

    // Revalidate paths that display profile data
    revalidatePath("/profile", "page");
    revalidatePath("/dashboard", "page");
    revalidatePath("/(dashboard)", "layout");

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Cache revalidation error:", error);
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.json(
      { error: "Failed to revalidate cache" },
      { status: 500 }
    );
  }
}

export const POST = withCSRFProtection(handlePOST);
