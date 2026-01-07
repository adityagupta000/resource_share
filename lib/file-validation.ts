// lib/file-validation.ts
/**
 * Server-side file validation utilities
 * Prevents malicious file uploads
 */

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

// Allowed MIME types for resources
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

// Allowed file extensions
const ALLOWED_EXTENSIONS = new Set([
  ".pdf",
  ".doc",
  ".docx",
  ".ppt",
  ".pptx",
  ".txt",
  ".xls",
  ".xlsx",
]);

// Allowed image MIME types for lost items
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

const ALLOWED_IMAGE_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
]);

// Magic bytes for file type verification
const FILE_SIGNATURES: Record<string, number[][]> = {
  "application/pdf": [[0x25, 0x50, 0x44, 0x46]], // %PDF
  "image/jpeg": [[0xff, 0xd8, 0xff]],
  "image/png": [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  "image/gif": [
    [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], // GIF87a
    [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], // GIF89a
  ],
  "image/webp": [[0x52, 0x49, 0x46, 0x46]], // RIFF (WebP)
};

/**
 * Validates file based on extension and MIME type
 */
export function validateFileType(
  fileName: string,
  mimeType: string,
  allowImages: boolean = false
): FileValidationResult {
  const extension = fileName.toLowerCase().slice(fileName.lastIndexOf("."));

  // Check extension whitelist
  const allowedExtensions = allowImages
    ? new Set([...ALLOWED_EXTENSIONS, ...ALLOWED_IMAGE_EXTENSIONS])
    : ALLOWED_EXTENSIONS;

  if (!allowedExtensions.has(extension)) {
    return {
      valid: false,
      error: `File type not allowed. Allowed types: ${Array.from(
        allowedExtensions
      ).join(", ")}`,
    };
  }

  // Check MIME type whitelist
  const allowedTypes = allowImages
    ? new Set([...ALLOWED_MIME_TYPES, ...ALLOWED_IMAGE_TYPES])
    : ALLOWED_MIME_TYPES;

  if (!allowedTypes.has(mimeType)) {
    return {
      valid: false,
      error: "Invalid file MIME type",
    };
  }

  return { valid: true };
}

/**
 * Validates file size
 */
export function validateFileSize(
  fileSize: number,
  maxSizeBytes: number = 50 * 1024 * 1024
): FileValidationResult {
  if (fileSize > maxSizeBytes) {
    return {
      valid: false,
      error: `File size exceeds maximum of ${maxSizeBytes / 1024 / 1024}MB`,
    };
  }

  if (fileSize === 0) {
    return {
      valid: false,
      error: "File is empty",
    };
  }

  return { valid: true };
}

/**
 * Verifies file signature (magic bytes) matches claimed MIME type
 * This prevents files from being disguised with wrong extensions
 */
export async function verifyFileSignature(
  fileBuffer: ArrayBuffer,
  mimeType: string
): Promise<FileValidationResult> {
  const signatures = FILE_SIGNATURES[mimeType];
  if (!signatures) {
    // MIME type not in our signature database - allow but log
    console.warn(`No signature verification for MIME type: ${mimeType}`);
    return { valid: true };
  }

  const bytes = new Uint8Array(fileBuffer.slice(0, 20)); // Read first 20 bytes

  // Check if any signature matches
  const matches = signatures.some((signature) =>
    signature.every((byte, index) => bytes[index] === byte)
  );

  if (!matches) {
    return {
      valid: false,
      error: "File signature does not match declared type",
    };
  }

  return { valid: true };
}

/**
 * Scans file for suspicious content patterns
 */
export function scanForMaliciousContent(content: string): FileValidationResult {
  // Check for script tags
  const scriptPattern = /<script|javascript:|onerror=|onload=/gi;
  if (scriptPattern.test(content)) {
    return {
      valid: false,
      error: "File contains potentially malicious script content",
    };
  }

  // Check for SQL injection patterns
  const sqlPattern =
    /(\bDROP\b|\bDELETE\b|\bINSERT\b|\bUPDATE\b).*(\bTABLE\b|\bFROM\b)/gi;
  if (sqlPattern.test(content)) {
    return {
      valid: false,
      error: "File contains suspicious SQL patterns",
    };
  }

  return { valid: true };
}

/**
 * Comprehensive file validation
 */
export async function validateUploadedFile(
  file: File,
  options: {
    allowImages?: boolean;
    maxSize?: number;
    verifySignature?: boolean;
  } = {}
): Promise<FileValidationResult> {
  const {
    allowImages = false,
    maxSize = 50 * 1024 * 1024,
    verifySignature = true,
  } = options;

  // 1. Validate file size
  const sizeValidation = validateFileSize(file.size, maxSize);
  if (!sizeValidation.valid) {
    return sizeValidation;
  }

  // 2. Validate file type
  const typeValidation = validateFileType(file.name, file.type, allowImages);
  if (!typeValidation.valid) {
    return typeValidation;
  }

  // 3. Verify file signature (optional but recommended)
  if (verifySignature) {
    try {
      const buffer = await file.arrayBuffer();
      const signatureValidation = await verifyFileSignature(buffer, file.type);
      if (!signatureValidation.valid) {
        return signatureValidation;
      }
    } catch (error) {
      return {
        valid: false,
        error: "Failed to verify file signature",
      };
    }
  }

  // 4. For text files, scan content
  if (file.type === "text/plain") {
    try {
      const text = await file.text();
      const contentValidation = scanForMaliciousContent(text);
      if (!contentValidation.valid) {
        return contentValidation;
      }
    } catch (error) {
      // If we can't read the file, allow it but log
      console.warn("Could not scan file content:", error);
    }
  }

  return { valid: true };
}

/**
 * Generate safe file path with timestamp and UUID
 */
export function generateSafeFilePath(
  userId: string,
  originalFileName: string,
  prefix: string = "resources"
): string {
  const timestamp = Date.now();
  const randomSuffix = Math.random().toString(36).substring(2, 8);
  const extension = originalFileName
    .toLowerCase()
    .slice(originalFileName.lastIndexOf("."));

  // Sanitize file name (remove path traversal attempts)
  const safeName = originalFileName
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .slice(0, 100);

  return `${prefix}/${userId}/${timestamp}-${randomSuffix}${extension}`;
}
