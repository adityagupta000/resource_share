/**
 * Local File Upload API
 * Replaces Supabase Storage with local filesystem storage
 * POST /api/upload - Upload file
 * DELETE /api/upload?path=... - Delete file
 */

import { type NextRequest, NextResponse } from "next/server";
import {
  internalServerErrorResponse,
  withAuth,
  withAuthenticatedRateLimit,
} from "@/lib/api-utils";
import {
  IMAGE_MAX_BYTES,
  MAX_MULTIPART_BYTES,
  RESOURCE_MAX_BYTES,
  validateUploadedFile,
} from "@/lib/file-validation";
import {
  uploadPrivateFile,
  deletePrivateFile,
  validateFileType,
  isAllowedExtension
} from "@/lib/storage/local";
import { withCSRFProtection } from "@/lib/csrf.server";
import { query, transaction } from "@/lib/database/client";
import { getFileIdFromReference } from "@/lib/storage/assets";

class UploadPayloadTooLargeError extends Error {}
class MalformedUploadError extends Error {}

async function parseUploadForm(request: NextRequest): Promise<FormData> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_MULTIPART_BYTES) {
    throw new UploadPayloadTooLargeError();
  }
  if (!request.body) {
    throw new Error("Upload body is missing");
  }

  let bytesRead = 0;
  const boundedBody = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytesRead += chunk.byteLength;
        if (bytesRead > MAX_MULTIPART_BYTES) {
          throw new UploadPayloadTooLargeError();
        }
        controller.enqueue(chunk);
      },
    }),
  );
  const requestInit: RequestInit & { duplex: "half" } = {
    method: request.method,
    headers: request.headers,
    body: boundedBody,
    duplex: "half",
  };
  const boundedRequest = new Request(request.url, requestInit);
  try {
    return await boundedRequest.formData();
  } catch {
    throw new MalformedUploadError();
  }
}

/**
 * Upload file to local storage
 * POST /api/upload
 */
async function handlePOST(request: NextRequest) {
  // Rate limiting: 10 uploads per minute per user
  const rateLimitResult = await withAuthenticatedRateLimit(request, "upload", 10);

  if (!rateLimitResult.success) {
    return rateLimitResult.response!;
  }

  const userId = rateLimitResult.userId!;
  try {
    let formData: FormData;
    try {
      formData = await parseUploadForm(request);
    } catch (error) {
      if (error instanceof UploadPayloadTooLargeError) {
        return NextResponse.json(
          { error: "Upload request is too large" },
          { status: 413 },
        );
      }
      if (error instanceof MalformedUploadError) {
        return NextResponse.json(
          { error: "Malformed multipart upload" },
          { status: 400 },
        );
      }
      throw error;
    }

    const file = formData.get("file");
    const fileType = formData.get("type");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "A file is required" },
        { status: 400 },
      );
    }
    if (fileType !== "resource" && fileType !== "image" && fileType !== "profile") {
      return NextResponse.json(
        { error: "Upload type must be resource, image, or profile" },
        { status: 400 },
      );
    }

    const isImageUpload = fileType === "image" || fileType === "profile";
    const maxSize = isImageUpload ? IMAGE_MAX_BYTES : RESOURCE_MAX_BYTES;
    if (file.size === 0) {
      return NextResponse.json(
        { error: "The uploaded file is empty" },
        { status: 400 },
      );
    }
    if (file.size > maxSize) {
      return NextResponse.json(
        {
          error:
            isImageUpload
              ? "Image exceeds the 10 MiB limit"
              : "Document exceeds the 50 MiB limit",
        },
        { status: 413 },
      );
    }

    // Validate file type
    const category = isImageUpload ? "image" : "document";
    if (!validateFileType(file.type, category)) {
      return NextResponse.json(
        {
          error:
            isImageUpload
              ? "Unsupported or mismatched image type"
              : "Unsupported or mismatched document type",
        },
        { status: 415 },
      );
    }

    // Validate file extension
    if (!isAllowedExtension(file.name, category)) {
      return NextResponse.json(
        { error: "Unsupported file extension" },
        { status: 415 },
      );
    }

    // Server-side file validation
    const validationOptions = {
      allowImages: isImageUpload,
      maxSize,
      verifySignature: true,
    };

    const validation = await validateUploadedFile(file, validationOptions);

    if (!validation.valid) {
      const malformedSignature =
        validation.error?.toLowerCase().includes("signature") ||
        validation.error?.toLowerCase().includes("mime") ||
        validation.error?.toLowerCase().includes("extension");
      return NextResponse.json(
        { error: malformedSignature ? "File content does not match its format" : "The uploaded file is invalid" },
        { status: malformedSignature ? 415 : 400 },
      );
    }

    // Convert File to Buffer
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Upload to local storage
    const purpose =
      fileType === "profile"
        ? "profile"
        : fileType === "image"
          ? "lost_item"
          : "resource";
    const uploaded = await uploadPrivateFile(
      buffer,
      file.name,
      purpose,
      file.type,
    );
    const assetId = uploaded.id;
    try {
      await query(
        `INSERT INTO public.file_assets
         (id, owner_id, purpose, storage_key, original_name, content_type, size_bytes, sha256, status, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'temporary', NOW() + INTERVAL '1 hour')`,
        [
          assetId,
          userId,
          purpose,
          uploaded.storageKey,
          uploaded.originalName,
          file.type,
          uploaded.sizeBytes,
          uploaded.sha256,
        ],
      );
    } catch (error) {
      try {
        await deletePrivateFile(uploaded.storageKey);
      } catch (cleanupError) {
        console.error("[Upload] Failed to remove bytes after inventory failure", cleanupError);
      }
      throw error;
    }

    // Return data; NextResponse serialization is added below.
    return NextResponse.json({
      success: true,
      data: {
        assetId,
        reference: `/api/files/${assetId}`,
        fileName: uploaded.originalName,
        fileSize: uploaded.sizeBytes,
        fileType: file.type,
      },
    }, { status: 200 });
  } catch (error) {
    return internalServerErrorResponse("upload.failed", error);
  }
}

/**
 * Delete uploaded file
 * DELETE /api/upload?fileId=...
 */
async function handleDELETE(request: NextRequest) {
  return withAuth(async (userId, req) => {
    const { searchParams } = new URL(req.url);
    const fileId = searchParams.get("fileId") || getFileIdFromReference(searchParams.get("path"));
    if (!fileId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId)) {
      return NextResponse.json({ error: "Invalid file ID" }, { status: 400 });
    }
    const storageKey = await transaction(async (client) => {
      const assetResult = await client.query<{ storage_key: string }>(
        `SELECT storage_key FROM public.file_assets
         WHERE id = $1 AND owner_id = $2 AND status = 'temporary'
           AND resource_id IS NULL AND lost_item_id IS NULL
         FOR UPDATE`,
        [fileId, userId],
      );
      const asset = assetResult.rows[0];
      if (!asset) {
        return null;
      }
      const updated = await client.query(
        `UPDATE public.file_assets
         SET status = 'pending_deletion', expires_at = NULL
         WHERE id = $1 AND owner_id = $2 AND status = 'temporary'
           AND resource_id IS NULL AND lost_item_id IS NULL`,
        [fileId, userId],
      );
      return updated.rowCount === 1 ? asset.storage_key : null;
    });
    if (!storageKey) {
      return NextResponse.json(
        { error: "File not found" },
        { status: 404, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    await deletePrivateFile(storageKey);
    await query(
      `DELETE FROM public.file_assets
       WHERE id = $1 AND owner_id = $2 AND status = 'pending_deletion'
         AND resource_id IS NULL AND lost_item_id IS NULL`,
      [fileId, userId],
    );

    return { success: true };
  }, request);
}

export const POST = withCSRFProtection(handlePOST);
export const DELETE = withCSRFProtection(handleDELETE);
