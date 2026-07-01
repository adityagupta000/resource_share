import { NextRequest, NextResponse } from "next/server";
import { revalidateTag, revalidatePath } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import { requireAuth } from "@/lib/auth/middleware";

export async function POST(request: NextRequest) {
  try {
    // Get the current user
    const user = await requireAuth(request);

    // Revalidate paths that display profile data
    revalidatePath("/profile", "page");
    revalidatePath("/dashboard", "page");
    revalidatePath("/(dashboard)", "layout");

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Cache revalidation error:", error);
    return NextResponse.json(
      { error: "Failed to revalidate cache" },
      { status: 500 }
    );
  }
}
