import { requireAuth } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";
import { type NextRequest, NextResponse } from "next/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import { withRateLimit } from "@/lib/api-utils";
import { createClient } from "@supabase/supabase-js";

const handlePOST = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    try {
      const rateLimit = await withRateLimit(request, "download", 30);
      if (!rateLimit.success) {
        return rateLimit.response!;
      }

      const { id } = await params;
      const user = await requireAuth(request);

      // Fetch resource
      const resourceResult = await query(
        `SELECT file_url, file_name, downloads FROM resources WHERE id = $1`,
        [id]
      );

      const resource = resourceResult.rows[0];

      if (!resource) {
        return NextResponse.json(
          { error: "Resource not found" },
          { status: 404 },
        );
      }

      // Increment download count (fire and forget)
      query(
        `UPDATE resources SET downloads = $1 WHERE id = $2`,
        [(resource.downloads || 0) + 1, id]
      ).then(
        () => console.log("Download count updated"),
        (err) => console.error("Failed to update download count:", err),
      );

      // ✅ Extract file path from URL
      const urlParts = resource.file_url.split("/");
      const bucketIndex = urlParts.findIndex(
        (part: string) => part === "resources",
      );

      if (bucketIndex === -1) {
        return NextResponse.json(
          { error: "Invalid file URL" },
          { status: 400 },
        );
      }

      const filePath = decodeURIComponent(
        urlParts
          .slice(bucketIndex + 1)
          .join("/")
          .split("?")[0]
      );

      // ✅ Download file from storage (using Supabase storage for now)
      const supabaseStorage = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      );

      const { data: fileData, error: downloadError } = await supabaseStorage.storage
        .from("resources")
        .download(filePath);

      if (downloadError || !fileData) {
        console.error("Download error:", downloadError);

        // Fallback: try to create signed URL
        const { data: signedUrlData, error: signedUrlError } =
          await supabaseStorage.storage.from("resources").createSignedUrl(filePath, 60, {
            download: resource.file_name || true,
          });

        if (signedUrlError || !signedUrlData) {
          return NextResponse.json(
            { error: "Failed to download file" },
            { status: 500 },
          );
        }

        // Return signed URL as fallback
        return NextResponse.json({
          url: signedUrlData.signedUrl,
          fileName: resource.file_name || "resource",
        });
      }

      // ✅ Stream file directly to client
      const fileName = resource.file_name || "resource.pdf";
      const contentType = fileData.type || "application/pdf";

      return new NextResponse(fileData, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=0",
        },
      });
    } catch (error) {
      console.error("[v0] Download Error:", error);
      return NextResponse.json(
        { error: "Failed to process download" },
        { status: 500 },
      );
    }
  },
);

export { handlePOST as POST };
