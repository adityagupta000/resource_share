/**
 * Local File Storage
 * Replaces Supabase Storage with local filesystem storage
 */

import { writeFile, mkdir, unlink, open, realpath } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { createHash, randomBytes, randomUUID } from 'crypto';
import {
  deletePrivateObject,
  getPrivateStorageConfig,
  putPrivateObject,
} from '../../scripts/private-object-storage';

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

function getPrivateRoot(): string {
  const config = getPrivateStorageConfig();
  if (config.backend !== 'local') {
    throw new Error('Filesystem storage is not configured');
  }
  return config.root;
}

function validatePrivateKey(storageKey: string): { category: string; fileName: string } {
  if (
    storageKey.includes('..') ||
    storageKey.includes('\\') ||
    storageKey.startsWith('/') ||
    storageKey.split('/').length !== 2
  ) {
    throw new Error('Invalid private storage key');
  }
  const [category, fileName] = storageKey.split('/');
  if (!['resources', 'lost-items', 'profiles'].includes(category) || !fileName) {
    throw new Error('Invalid private storage key');
  }
  return { category, fileName };
}

export async function openPrivateFileHandle(storageKey: string) {
  const { category } = validatePrivateKey(storageKey);
  const root = getPrivateRoot();
  const categoryDir = path.join(/*turbopackIgnore: true*/ root, category);

  if (
    !existsSync(/*turbopackIgnore: true*/ root) ||
    !existsSync(/*turbopackIgnore: true*/ categoryDir)
  ) {
    throw new Error('Private storage directory not found');
  }
  const realRoot = await realpath(/*turbopackIgnore: true*/ root);
  const realCategory = await realpath(/*turbopackIgnore: true*/ categoryDir);
  if (!realCategory.startsWith(realRoot + path.sep)) {
    throw new Error('Private storage directory escaped its root');
  }

  const target = path.join(/*turbopackIgnore: true*/ root, storageKey);
  const realTarget = await realpath(/*turbopackIgnore: true*/ target).catch(() => null);
  if (!realTarget || !realTarget.startsWith(realCategory + path.sep)) {
    throw new Error('Private storage target is outside its category');
  }
  const handle = await open(realTarget, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) {
      throw new Error('Private storage target is not a regular file');
    }
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function openPrivateFile(storageKey: string): Promise<Buffer> {
  const handle = await openPrivateFileHandle(storageKey);
  try {
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export async function uploadPrivateFile(
  file: Buffer,
  originalName: string,
  purpose: 'resource' | 'lost_item' | 'profile' | 'resources' | 'lost-items' | 'profiles',
  contentType = 'application/octet-stream',
): Promise<{
  id: string;
  storageKey: string;
  sha256: string;
  sizeBytes: number;
  originalName: string;
}> {
  const category = purpose === 'lost_item' || purpose === 'lost-items'
    ? 'lost-items'
    : purpose === 'profile' || purpose === 'profiles'
      ? 'profiles'
      : 'resources';
  const safeName = generateSafeFilename(originalName);
  const id = randomUUID();
  const storageKey = `${category}/${id}-${safeName}`;
  const config = getPrivateStorageConfig();
  if (config.backend === 's3') {
    await putPrivateObject(storageKey, file, contentType, config);
  } else {
    const root = config.root;
    const categoryDir = path.join(/*turbopackIgnore: true*/ root, category);
    await mkdir(/*turbopackIgnore: true*/ categoryDir, { recursive: true });
    await writeFile(/*turbopackIgnore: true*/ path.join(root, storageKey), file, { flag: 'wx' });
  }
  return {
    id,
    storageKey,
    sha256: createHash('sha256').update(file).digest('hex'),
    sizeBytes: file.length,
    originalName: path.basename(originalName),
  };
}

export async function deletePrivateFile(storageKey: string): Promise<void> {
  validatePrivateKey(storageKey);
  const config = getPrivateStorageConfig();
  if (config.backend === 's3') {
    await deletePrivateObject(storageKey, config);
    return;
  }
  const target = path.join(
    /*turbopackIgnore: true*/ config.root,
    storageKey,
  );
  try {
    await unlink(target);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return;
    }
    throw error;
  }
}
