/**
 * Local File Storage
 * Replaces Supabase Storage with local filesystem storage
 */

import { writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';

// Storage directory (inside public for serving static files)
const STORAGE_ROOT = path.join(process.cwd(), 'public', 'uploads');

// Allowed file types
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
const ALLOWED_DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
];

/**
 * Validate file type
 */
export function validateFileType(mimeType: string, category: 'image' | 'document'): boolean {
  const allowed = category === 'image' ? ALLOWED_IMAGE_TYPES : ALLOWED_DOCUMENT_TYPES;
  return allowed.includes(mimeType);
}

/**
 * Generate safe filename (prevents path traversal)
 */
export function generateSafeFilename(originalName: string): string {
  // Remove any path components
  const basename = path.basename(originalName);

  // Generate random prefix to prevent conflicts
  const randomPrefix = randomBytes(8).toString('hex');

  // Clean filename (only alphanumeric, dots, hyphens, underscores)
  const cleanName = basename.replace(/[^a-zA-Z0-9._-]/g, '_');

  return `${randomPrefix}-${cleanName}`;
}

/**
 * Upload file to local storage
 */
export async function uploadFile(
  file: Buffer,
  originalName: string,
  category: 'resources' | 'lost-items' | 'profiles',
  userId: string
): Promise<{ path: string; url: string }> {
  // Create directory structure: /uploads/{category}/{userId}/
  const categoryDir = path.join(STORAGE_ROOT, category, userId);

  // Ensure directory exists
  if (!existsSync(categoryDir)) {
    await mkdir(categoryDir, { recursive: true });
  }

  // Generate safe filename
  const safeFilename = generateSafeFilename(originalName);
  const filePath = path.join(categoryDir, safeFilename);

  // Write file
  await writeFile(filePath, file);

  // Return relative path and public URL
  const relativePath = path.relative(STORAGE_ROOT, filePath);
  const publicUrl = `/uploads/${relativePath.replace(/\\/g, '/')}`;

  return {
    path: relativePath,
    url: publicUrl,
  };
}

/**
 * Get public URL for a file
 */
export function getPublicUrl(filePath: string): string {
  return `/uploads/${filePath.replace(/\\/g, '/')}`;
}

/**
 * Delete file from local storage
 */
export async function deleteFile(filePath: string): Promise<void> {
  const fs = await import('fs/promises');
  const fullPath = path.join(STORAGE_ROOT, filePath);

  try {
    await fs.unlink(fullPath);
  } catch (error) {
    console.error('[Storage] Failed to delete file:', error);
    // Don't throw - file might already be deleted
  }
}

/**
 * Validate file size
 */
export function validateFileSize(size: number, maxSizeMB: number = 50): boolean {
  const maxSizeBytes = maxSizeMB * 1024 * 1024;
  return size <= maxSizeBytes;
}

/**
 * Get file extension from filename
 */
export function getFileExtension(filename: string): string {
  return path.extname(filename).toLowerCase();
}

/**
 * Check if file extension is allowed
 */
export function isAllowedExtension(filename: string, category: 'image' | 'document'): boolean {
  const ext = getFileExtension(filename);

  const allowedImageExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
  const allowedDocExts = ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.txt'];

  const allowed = category === 'image' ? allowedImageExts : allowedDocExts;
  return allowed.includes(ext);
}
