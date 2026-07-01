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
    // Parse multipart form data
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const fileType = formData.get("type") as string; // "resource" or "image"

    if (!file) {
      throw new Error("No file provided");
    }

    // Validate file type
    const category = fileType === "image" ? "image" : "document";
    if (!validateFileType(file.type, category)) {
      throw new Error(`Invalid file type. Allowed: ${category === 'image' ? 'images' : 'documents'}`);
    }

    // Validate file extension
    if (!isAllowedExtension(file.name, category)) {
      throw new Error("File extension not allowed");
    }

    // Validate file size (10MB for images, 50MB for documents)
    const maxSize = fileType === "image" ? 10 : 50;
    if (!validateFileSize(file.size, maxSize)) {
      throw new Error(`File too large. Max size: ${maxSize}MB`);
    }

    // Server-side file validation
    const validationOptions = {
      allowImages: fileType === "image",
      maxSize: maxSize * 1024 * 1024,
      verifySignature: true,
    };

    const validation = await validateUploadedFile(file, validationOptions);

    if (!validation.valid) {
      throw new Error(validation.error || "File validation failed");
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

    // Return data (withAuth will wrap in NextResponse.json)
    return {
      success: true,
      data: {
        filePath,
        publicUrl,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
      },
    };
  }, request);
}

/**
 * Delete uploaded file
 * DELETE /api/upload?path=...
 */
export async function DELETE(request: NextRequest) {
  return withAuth(async (userId, req) => {
    const { searchParams } = new URL(req.url);
    const filePath = searchParams.get("path");

    if (!filePath) {
      throw new Error("No file path provided");
    }

    // Security: Ensure file belongs to user
    if (!filePath.includes(userId)) {
      throw new Error("Forbidden: You can only delete your own files");
    }

    // Security: Prevent path traversal
    if (filePath.includes("..") || filePath.includes("//")) {
      throw new Error("Invalid file path");
    }

    // Delete from local storage
    await deleteFile(filePath);

    return { success: true };
  }, request);
}
