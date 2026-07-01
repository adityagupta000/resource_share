// app/api/upload/route.ts
import { type NextRequest, NextResponse } from "next/server";
import { withAuth, withRateLimit } from "@/lib/api-utils";
import {
  validateUploadedFile,
  generateSafeFilePath,
} from "@/lib/file-validation";
import { createClient } from "@supabase/supabase-js";

/**
 * Secure file upload endpoint with validation
 * POST /api/upload
 */
export async function POST(request: NextRequest) {
  // Rate limiting: 10 uploads per minute per user
  const ip = request.headers.get("x-forwarded-for") || "unknown";
  const rateLimitResult = await withRateLimit(request, `upload-${ip}`, 10);

  if (!rateLimitResult.success) {
    return rateLimitResult.response!;
  }

  return withAuth(async (userId, req) => {
    try {
      // Parse multipart form data
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      const fileType = formData.get("type") as string; // "resource" or "image"

      if (!file) {
        return NextResponse.json(
          { error: "No file provided" },
          { status: 400 }
        );
      }

      // ✅ CRITICAL: Server-side file validation
      const validationOptions = {
        allowImages: fileType === "image",
        maxSize: fileType === "image" ? 10 * 1024 * 1024 : 50 * 1024 * 1024, // 10MB images, 50MB docs
        verifySignature: true,
      };

      const validation = await validateUploadedFile(file, validationOptions);

      if (!validation.valid) {
        return NextResponse.json(
          { error: validation.error || "File validation failed" },
          { status: 400 }
        );
      }

      // ✅ Generate safe file path (prevents path traversal)
      const prefix = fileType === "image" ? "lost-items" : "resources";
      const filePath = generateSafeFilePath(userId, file.name, prefix);

      // ✅ Upload to Supabase Storage with proper permissions
      const supabaseStorage = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      );

      const { data: uploadData, error: uploadError } = await supabaseStorage.storage
        .from("resources")
        .upload(filePath, file, {
          cacheControl: "3600",
          upsert: false, // Prevent overwriting
          contentType: file.type,
        });

      if (uploadError) {
        console.error("[Upload] Storage error:", uploadError);
        return NextResponse.json(
          { error: "Failed to upload file to storage" },
          { status: 500 }
        );
      }

      // Get public URL
      const {
        data: { publicUrl },
      } = supabaseStorage.storage.from("resources").getPublicUrl(filePath);

      return NextResponse.json({
        success: true,
        data: {
          filePath,
          publicUrl,
          fileName: file.name,
          fileSize: file.size,
          fileType: file.type,
        },
      });
    } catch (error: any) {
      console.error("[Upload] Unexpected error:", error);
      return NextResponse.json({ error: "Upload failed" }, { status: 500 });
    }
  }, request);
}

/**
 * Delete uploaded file
 * DELETE /api/upload?path=...
 */
export async function DELETE(request: NextRequest) {
  return withAuth(async (userId, req) => {
    try {
      const { searchParams } = new URL(req.url);
      const filePath = searchParams.get("path");

      if (!filePath) {
        return NextResponse.json(
          { error: "No file path provided" },
          { status: 400 }
        );
      }

      if (!filePath.includes(userId)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      if (filePath.includes("..") || filePath.includes("//")) {
        return NextResponse.json(
          { error: "Invalid file path" },
          { status: 400 }
        );
      }

      const supabaseStorage = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      );

      const { error } = await supabaseStorage.storage
        .from("resources")
        .remove([filePath]);

      if (error) {
        console.error("[Upload] Delete error:", error);
        return NextResponse.json(
          { error: "Failed to delete file" },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true });
    } catch (error: any) {
      console.error("[Upload] Delete error:", error);
      return NextResponse.json({ error: "Delete failed" }, { status: 500 });
    }
  }, request);
}
