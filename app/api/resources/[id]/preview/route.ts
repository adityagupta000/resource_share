import { requireAuth } from "@/lib/auth/middleware";
import { query } from "@/lib/database/client";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { withRateLimit } from "@/lib/api-utils";
import { validateUUID } from "@/lib/authorization";

function extractResourceFilePath(fileUrl: string): string | null {
  try {
    const urlParts = fileUrl.split("/");
    const bucketIndex = urlParts.findIndex((part) => part === "resources");

    if (bucketIndex === -1) {
      return null;
    }

    const path = decodeURIComponent(
      urlParts
        .slice(bucketIndex + 1)
        .join("/")
        .split("?")[0],
    );

    if (!path || path.startsWith("/") || path.includes("..")) {
      return null;
    }

    return path;
  } catch {
    return null;
  }
}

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

    const filePath = extractResourceFilePath(resource.file_url);
    if (!filePath) {
      return NextResponse.json(
        { error: "Invalid resource file path" },
        { status: 400 },
      );
    }

    const supabase = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
    );

    const { data: fileData, error: downloadError } = await supabase.storage
      .from("resources")
      .download(filePath);

    if (downloadError || !fileData) {
      console.error("Preview download error:", downloadError);
      return NextResponse.json(
        { error: "Failed to load preview file" },
        { status: 500 },
      );
    }

    const contentType =
      resource.file_type || fileData.type || "application/pdf";
    if (contentType !== "application/pdf") {
      return NextResponse.json(
        { error: "Preview is only available for PDF files" },
        { status: 415 },
      );
    }

    const fileName = sanitizeFileName(resource.file_name || "resource.pdf");

    return new NextResponse(fileData, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename=\"${fileName}\"`,
        "X-Content-Type-Options": "nosniff",
        Vary: "Cookie",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    console.error("[Preview API Error]:", error);
    return NextResponse.json(
      { error: "Failed to load preview" },
      { status: 500 },
    );
  }
}
