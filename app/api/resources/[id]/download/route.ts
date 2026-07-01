import { requireAuth } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";
import { type NextRequest, NextResponse } from "next/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import { withRateLimit } from "@/lib/api-utils";
import { extractFilePathFromUrl, readFileFromStorage, getMimeType } from "@/lib/storage/server";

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
        `SELECT file_url, file_name, file_type, downloads FROM resources WHERE id = $1`,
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
        () => console.log("Download count updated for resource", id),
        (err) => console.error("Failed to update download count:", err),
      );

      // Extract file path from URL
      const filePath = extractFilePathFromUrl(resource.file_url);
      if (!filePath) {
        console.error("Invalid file URL:", resource.file_url);
        return NextResponse.json(
          { error: "Invalid file URL format" },
          { status: 400 },
        );
      }

      // Read file from local storage
      const fileBuffer = await readFileFromStorage(filePath);

      // Determine content type
      const fileName = resource.file_name || "resource.pdf";
      const contentType = resource.file_type || getMimeType(fileName);

      // Convert Buffer to ArrayBuffer for NextResponse
      const arrayBuffer = fileBuffer.buffer.slice(
        fileBuffer.byteOffset,
        fileBuffer.byteOffset + fileBuffer.byteLength
      );

      // Stream file directly to client
      return new NextResponse(arrayBuffer, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "Content-Length": fileBuffer.length.toString(),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=0, no-cache, no-store, must-revalidate",
        },
      });
    } catch (error) {
      console.error("[Download Error]:", error);
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Failed to process download" },
        { status: 500 },
      );
    }
  },
);

export { handlePOST as POST };
