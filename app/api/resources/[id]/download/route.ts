import { createClient } from "@/lib/supabase/server";
import { type NextRequest, NextResponse } from "next/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import { withRateLimit } from "@/lib/api-utils";

const handlePOST = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    try {
      const rateLimit = await withRateLimit(request, "download", 30);
      if (!rateLimit.success) {
        return rateLimit.response!;
      }

      const { id } = await params;
      const supabase = await createClient();

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      // Fetch resource
      const { data: resource, error: fetchError } = await supabase
        .from("resources")
        .select("file_url, file_name, downloads")
        .eq("id", id)
        .single();

      if (fetchError || !resource) {
        return NextResponse.json(
          { error: "Resource not found" },
          { status: 404 }
        );
      }

      await supabase
        .from("resources")
        .update({ downloads: (resource.downloads || 0) + 1 })
        .eq("id", id);

      return NextResponse.json({
        url: resource.file_url,
        fileName: resource.file_name || "resource",
      });
    } catch (error) {
      console.error("[v0] Download Error:", error);
      return NextResponse.json(
        { error: "Failed to process download" },
        { status: 500 }
      );
    }
  }
);

export { handlePOST as POST };
