/**
 * Private File Upload API
 * Uses local storage in development and the configured private S3-compatible
 * object store in production.
 * POST /api/upload - Upload file
 * DELETE /api/upload?path=... - Delete file
 */

import { type NextRequest, NextResponse } from "next/server";
import {
  withAuth,
  withAuthenticatedRateLimit,
} from "@/lib/api-utils";
import { logger } from "@/lib/logger";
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

function getSafeStorageDiagnostics() {
  let endpointHost: string | undefined;
  try {
    endpointHost = process.env.S3_ENDPOINT
      ? new URL(process.env.S3_ENDPOINT).hostname
      : undefined;
  } catch {
    endpointHost = "invalid";
  }

  return {
    backend:
      process.env.UPLOAD_STORAGE_BACKEND ||
      (process.env.NODE_ENV === "production" || process.env.S3_ENDPOINT
        ? "s3"
        : "local"),
    endpointHost,
    bucket: process.env.S3_BUCKET,
    appCredentialPairConfigured: Boolean(
      process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY,
    ),
  };
}

function getErrorDetails(error: unknown, stage: string) {
  if (!error || typeof error !== "object") {
    return {};
  }

  const record = error as {
    code?: unknown;
    constraint?: unknown;
    name?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  const codeCandidate =
    typeof record.code === "string"
      ? record.code
      : typeof record.name === "string"
        ? record.name
        : undefined;
  const errorCode =
    codeCandidate && /^[A-Za-z0-9_.-]{1,80}$/.test(codeCandidate)
      ? codeCandidate
      : undefined;
  const httpStatusCode = record.$metadata?.httpStatusCode;
  const databaseConstraint =
    typeof record.constraint === "string" &&
    /^[A-Za-z0-9_.-]{1,120}$/.test(record.constraint)
      ? record.constraint
      : undefined;
  const isStorageProviderStage =
    stage === "object_write" || stage === "object_cleanup";

  return {
    ...(errorCode
      ? { [isStorageProviderStage ? "providerErrorCode" : "errorCode"]: errorCode }
      : {}),
    ...(databaseConstraint ? { databaseConstraint } : {}),
    ...(isStorageProviderStage && typeof httpStatusCode === "number"
      ? { providerHttpStatus: httpStatusCode }
      : {}),
  };
}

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
    if (bytesRead > MAX_MULTIPART_BYTES) {
      throw new UploadPayloadTooLargeError();
    }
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
  let stage = "multipart_parse";
  try {
    let formData: FormData;
    try {
      formData = await parseUploadForm(request);
    } catch (error) {
      if (error instanceof UploadPayloadTooLargeError) {
        return NextResponse.json(
          {
            error: "Upload request exceeds the maximum file size.",
            fieldErrors: {
              file: `Maximum file size is ${IMAGE_MAX_BYTES / (1024 * 1024)} MiB for images and ${RESOURCE_MAX_BYTES / (1024 * 1024)} MiB for documents.`,
            },
          },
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

    stage = "file_validation";
    const file = formData.get("file");
    const fileType = formData.get("type");

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          error: "A file is required",
          fieldErrors: { file: "Choose a file to upload." },
        },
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
        {
          error: "The uploaded file is empty",
          fieldErrors: { file: "The selected file is empty. Choose another file." },
        },
        { status: 400 },
      );
    }
    if (file.size > maxSize) {
      return NextResponse.json(
        {
          error: isImageUpload
            ? `Image exceeds the ${IMAGE_MAX_BYTES / (1024 * 1024)} MiB limit.`
            : `Document exceeds the ${RESOURCE_MAX_BYTES / (1024 * 1024)} MiB limit.`,
          fieldErrors: {
            file: isImageUpload
              ? `Image must not exceed ${IMAGE_MAX_BYTES / (1024 * 1024)} MiB. Choose a smaller image.`
              : `File must not exceed ${RESOURCE_MAX_BYTES / (1024 * 1024)} MiB. Choose a smaller file.`,
          },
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
          fieldErrors: {
            file: isImageUpload
              ? "Choose a supported image in JPEG, PNG, GIF, or WebP format."
              : "Choose a supported PDF, DOC, DOCX, PPT, PPTX, TXT, XLS, or XLSX file.",
          },
        },
        { status: 415 },
      );
    }

    // Validate file extension
    if (!isAllowedExtension(file.name, category)) {
      return NextResponse.json(
        {
          error: "Unsupported file extension",
          fieldErrors: {
            file: isImageUpload
              ? "Choose a file with a JPEG, PNG, GIF, or WebP extension."
              : "Choose a file with a supported document extension.",
          },
        },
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
        {
          error: malformedSignature
            ? "File content does not match its format"
            : "The uploaded file is invalid",
          fieldErrors: {
            file: malformedSignature
              ? "The file content does not match its selected file type."
              : validation.error || "Choose a valid file.",
          },
        },
        { status: malformedSignature ? 415 : 400 },
      );
    }

    // Convert File to Buffer
    stage = "file_read";
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    stage = "object_write";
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
    stage = "database_record";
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
      const failedStage = stage;
      stage = "object_cleanup";
      try {
        await deletePrivateFile(uploaded.storageKey);
      } catch (cleanupError) {
        logger.error(
          "upload.cleanup_failed",
          new Error("Internal error"),
          {
            userId,
            storageKey: uploaded.storageKey,
            ...getErrorDetails(cleanupError, "object_cleanup"),
          },
        );
      }
      stage = failedStage;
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
    const requestId = crypto.randomUUID();
    logger.error("upload.failed", new Error("Internal error"), {
      requestId,
      userId,
      stage,
      ...getSafeStorageDiagnostics(),
      ...getErrorDetails(error, stage),
    });
    return NextResponse.json(
      { error: "Internal server error", code: "upload.failed", requestId },
      {
        status: 500,
        headers: {
          "Cache-Control": "private, no-store",
          "x-request-id": requestId,
        },
      },
    );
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
