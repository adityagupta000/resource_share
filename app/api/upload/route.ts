/**
 * Local File Upload API
 * Replaces Supabase Storage with local filesystem storage
 * POST /api/upload - Upload file
 * DELETE /api/upload?path=... - Delete file
 */

import { type NextRequest, NextResponse } from "next/server";
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { validateUploadedFile } from "@/lib/file-validation";
import {
  uploadFile,
  deleteFile,
  validateFileType,
  validateFileSize,
  isAllowedExtension
} from "@/lib/storage/local";

/**
 * Upload file to local storage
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

      // Validate file type
      const category = fileType === "image" ? "image" : "document";
      if (!validateFileType(file.type, category)) {
        return NextResponse.json(
          { error: `Invalid file type. Allowed: ${category === 'image' ? 'images' : 'documents'}` },
          { status: 400 }
        );
      }

      // Validate file extension
      if (!isAllowedExtension(file.name, category)) {
        return NextResponse.json(
          { error: "File extension not allowed" },
          { status: 400 }
        );
      }

      // Validate file size (10MB for images, 50MB for documents)
      const maxSize = fileType === "image" ? 10 : 50;
      if (!validateFileSize(file.size, maxSize)) {
        return NextResponse.json(
          { error: `File too large. Max size: ${maxSize}MB` },
          { status: 400 }
        );
      }

      // Server-side file validation
      const validationOptions = {
        allowImages: fileType === "image",
        maxSize: maxSize * 1024 * 1024,
        verifySignature: true,
      };

      const validation = await validateUploadedFile(file, validationOptions);

      if (!validation.valid) {
        return NextResponse.json(
          { error: validation.error || "File validation failed" },
          { status: 400 }
        );
      }

      // Convert File to Buffer
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      // Determine storage category
      const storageCategory = fileType === "image" ? "lost-items" : "resources";

      // Upload to local storage
      const { path: filePath, url: publicUrl } = await uploadFile(
        buffer,
        file.name,
        storageCategory,
        userId
      );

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
      return NextResponse.json(
        { error: "Upload failed: " + error.message },
        { status: 500 }
      );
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

      // Security: Ensure file belongs to user
      if (!filePath.includes(userId)) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      // Security: Prevent path traversal
      if (filePath.includes("..") || filePath.includes("//")) {
        return NextResponse.json(
          { error: "Invalid file path" },
          { status: 400 }
        );
      }

      // Delete from local storage
      await deleteFile(filePath);

      return NextResponse.json({ success: true });
    } catch (error: any) {
      console.error("[Upload] Delete error:", error);
      return NextResponse.json(
        { error: "Delete failed: " + error.message },
        { status: 500 }
      );
    }
  }, request);
}
