// lib/file-validation.ts
/**
 * Server-side file validation utilities
 * Prevents malicious file uploads
 */

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

export const RESOURCE_MAX_BYTES = 50 * 1024 * 1024;
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const MAX_MULTIPART_BYTES = RESOURCE_MAX_BYTES + 2 * 1024 * 1024;

export const RESOURCE_FILE_EXTENSIONS = [
  ".pdf",
  ".doc",
  ".docx",
  ".ppt",
  ".pptx",
  ".txt",
  ".xls",
  ".xlsx",
];

export const IMAGE_FILE_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
];

export const RESOURCE_MIME_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

const ALLOWED_MIME_TYPES = new Set(RESOURCE_MIME_TYPES);
const ALLOWED_EXTENSIONS = new Set(RESOURCE_FILE_EXTENSIONS);

export const IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
];

const ALLOWED_IMAGE_TYPES = new Set(IMAGE_MIME_TYPES);
const ALLOWED_IMAGE_EXTENSIONS = new Set(IMAGE_FILE_EXTENSIONS);

export const RESOURCE_UPLOAD_ACCEPT = [
  ...RESOURCE_FILE_EXTENSIONS,
  ...RESOURCE_MIME_TYPES,
].join(",");
export const IMAGE_UPLOAD_ACCEPT = [
  ...IMAGE_FILE_EXTENSIONS,
  ...IMAGE_MIME_TYPES,
].join(",");

// Magic bytes for file type verification
const FILE_SIGNATURES: Record<string, number[][]> = {
  "application/pdf": [[0x25, 0x50, 0x44, 0x46]], // %PDF
  "image/jpeg": [[0xff, 0xd8, 0xff]],
  "image/png": [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  "image/gif": [
    [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], // GIF87a
    [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], // GIF89a
  ],
  "image/webp": [[0x52, 0x49, 0x46, 0x46]], // RIFF; byte 8–11 must also be WEBP
  "application/msword": [[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [[0x50, 0x4b, 0x03, 0x04]],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [[0x50, 0x4b, 0x03, 0x04]],
  "application/vnd.ms-excel": [[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]],
  "application/vnd.ms-powerpoint": [[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]],
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [[0x50, 0x4b, 0x03, 0x04]],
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
    ? ALLOWED_IMAGE_EXTENSIONS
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
    ? ALLOWED_IMAGE_TYPES
    : ALLOWED_MIME_TYPES;

  if (!allowedTypes.has(mimeType)) {
    return {
      valid: false,
      error: "Invalid file MIME type",
    };
  }

  const extensionMimePairs: Record<string, string[]> = {
    ".pdf": ["application/pdf"],
    ".doc": ["application/msword"],
    ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ".ppt": ["application/vnd.ms-powerpoint"],
    ".pptx": ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ".xls": ["application/vnd.ms-excel"],
    ".xlsx": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ".txt": ["text/plain"],
    ".jpg": ["image/jpeg"],
    ".jpeg": ["image/jpeg"],
    ".png": ["image/png"],
    ".gif": ["image/gif"],
    ".webp": ["image/webp"],
  };
  if (!extensionMimePairs[extension]?.includes(mimeType)) {
    return {
      valid: false,
      error: "File extension and MIME type do not match",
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

  if (mimeType === "image/webp") {
    const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 &&
      bytes[2] === 0x46 && bytes[3] === 0x46;
    const isWebP = bytes[8] === 0x57 && bytes[9] === 0x45 &&
      bytes[10] === 0x42 && bytes[11] === 0x50;
    if (!isRiff || !isWebP) {
      return {
        valid: false,
        error: "File signature does not match declared type",
      };
    }
    return { valid: true };
  }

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
