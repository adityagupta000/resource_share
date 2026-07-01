import { requireAuth } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";
import { type NextRequest, NextResponse } from "next/server";
import { withRateLimit } from "@/lib/api-utils";
import { validateUUID } from "@/lib/authorization";
import { extractFilePathFromUrl, readFileFromStorage, getMimeType } from "@/lib/storage/server";

function sanitizeFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const rateLimit = await withRateLimit(request, "resource-preview", 60);
    if (!rateLimit.success) {
      return rateLimit.response!;
    }

    const { id } = await params;
    validateUUID(id);

    const user = await requireAuth(request);

    const resourceResult = await query(
      `SELECT file_url, file_name, file_type FROM resources WHERE id = $1`,
      [id]
    );

    const resource = resourceResult.rows[0];

    if (!resource) {
      return NextResponse.json(
        { error: "Resource not found" },
        { status: 404 },
      );
    }

    // Extract file path from URL
    const filePath = extractFilePathFromUrl(resource.file_url);
    if (!filePath) {
      console.error("Invalid file URL for preview:", resource.file_url);
      return NextResponse.json(
        { error: "Invalid resource file path" },
        { status: 400 },
      );
    }

    // Read file from local storage
    const fileBuffer = await readFileFromStorage(filePath);

    // Determine content type
    const contentType = resource.file_type || getMimeType(resource.file_name);

    // Only allow PDF previews
    if (contentType !== "application/pdf") {
      return NextResponse.json(
        { error: "Preview is only available for PDF files" },
        { status: 415 },
      );
    }

    const fileName = sanitizeFileName(resource.file_name || "resource.pdf");

    // Convert Buffer to ArrayBuffer for NextResponse
    const arrayBuffer = fileBuffer.buffer.slice(
      fileBuffer.byteOffset,
      fileBuffer.byteOffset + fileBuffer.byteLength
    );

    // Return PDF for inline viewing
    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename="${fileName}"`,
        "Content-Length": fileBuffer.length.toString(),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300, must-revalidate",
        "Vary": "Cookie",
      },
    });
  } catch (error) {
    console.error("[Preview API Error]:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load preview" },
      { status: 500 },
    );
  }
}
