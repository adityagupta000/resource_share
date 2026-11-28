/**
 * Server-side file retrieval for local storage
 * Used by download and preview endpoints
 */

import { readFile } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { Readable } from 'node:stream';
import { openPrivateFileHandle } from './local';
import {
  getPrivateObject,
  getPrivateStorageConfig,
} from '../../scripts/private-object-storage';

const STORAGE_ROOT = path.join(process.cwd(), 'public', 'uploads');

/**
 * Extract relative file path from URL
 * /uploads/resources/user-id/file.pdf -> resources/user-id/file.pdf
 */
export function extractFilePathFromUrl(fileUrl: string): string | null {
  try {
    // Handle both full URLs and relative paths
    const urlPath = fileUrl.startsWith('http')
      ? new URL(fileUrl).pathname
      : fileUrl;

    // Extract path after /uploads/
    const uploadsIndex = urlPath.indexOf('/uploads/');
    if (uploadsIndex === -1) {
      return null;
    }

    const relativePath = urlPath.substring(uploadsIndex + '/uploads/'.length);

    // Security: prevent path traversal
    if (relativePath.includes('..') || relativePath.includes('//') || relativePath.startsWith('/')) {
      return null;
    }

    return relativePath;
  } catch {
    return null;
  }
}

/**
 * Read file from local storage
 */
export async function readFileFromStorage(relativePath: string): Promise<Buffer> {
  // Security validation
  if (relativePath.includes('..') || relativePath.includes('//') || relativePath.startsWith('/')) {
    throw new Error('Invalid file path');
  }

  const fullPath = path.join(STORAGE_ROOT, relativePath);

  // Verify file exists
  if (!existsSync(fullPath)) {
    throw new Error('File not found');
  }

  // Verify path is within STORAGE_ROOT (prevent directory traversal)
  const normalizedPath = path.normalize(fullPath);
  const normalizedRoot = path.normalize(STORAGE_ROOT);
  if (!normalizedPath.startsWith(normalizedRoot)) {
    throw new Error('Access denied');
  }

  // Read and return file
  return await readFile(fullPath);
}

/**
 * Detect MIME type from file extension
 */
export function getMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();

  const mimeTypes: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.txt': 'text/plain',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
  };

  return mimeTypes[ext] || 'application/octet-stream';
}

export async function servePrivateFile(
  asset: {
    storage_key: string;
    original_name: string;
    content_type: string;
    size_bytes: number;
  },
  request: { headers: Headers },
  disposition: "inline" | "attachment" = "inline",
): Promise<Response> {
  const range = request.headers.get('range');
  const safeName = asset.original_name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const commonHeaders = {
    'content-type': asset.content_type,
    'content-disposition': `${disposition}; filename="${safeName}"`,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes',
  };

  const config = getPrivateStorageConfig();
  if (config.backend === 's3') {
    const parsedRange = parseByteRange(range, asset.size_bytes);
    if (parsedRange === false) {
      return new Response(null, {
        status: 416,
        headers: { ...commonHeaders, 'content-range': `bytes */${asset.size_bytes}` },
      });
    }

    const s3Range = parsedRange
      ? `bytes=${parsedRange.start}-${parsedRange.end}`
      : undefined;
    const result = await getPrivateObject(
      asset.storage_key,
      s3Range,
      config,
    );
    if (!result.Body) {
      throw new Error('Private object response did not contain a body');
    }
    const responseSize = parsedRange
      ? parsedRange.end - parsedRange.start + 1
      : asset.size_bytes;
    const headers: Record<string, string> = {
      ...commonHeaders,
      'content-length': String(responseSize),
    };
    if (parsedRange) {
      headers['content-range'] =
        `bytes ${parsedRange.start}-${parsedRange.end}/${asset.size_bytes}`;
    }
    return new Response(
      Readable.toWeb(result.Body as Readable) as ReadableStream<Uint8Array>,
      {
        status: parsedRange ? 206 : 200,
        headers,
      },
    );
  }

  const fileHandle = await openPrivateFileHandle(asset.storage_key);
  let size: number;
  try {
    size = (await fileHandle.stat()).size;
  } catch (error) {
    await fileHandle.close();
    throw error;
  }
  if (!range) {
    const stream = fileHandle.createReadStream({ autoClose: true });
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
      status: 200,
      headers: { ...commonHeaders, 'content-length': String(size) },
    });
  }
  const parsedRange = parseByteRange(range, size);
  if (parsedRange === false) {
    await fileHandle.close();
    return new Response(null, {
      status: 416,
      headers: { ...commonHeaders, 'content-range': `bytes */${size}` },
    });
  }
  const { start, end } = parsedRange!;
  const stream = fileHandle.createReadStream({ start, end, autoClose: true });
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
    status: 206,
    headers: {
      ...commonHeaders,
      'content-length': String(end - start + 1),
      'content-range': `bytes ${start}-${end}/${size}`,
      'accept-ranges': 'bytes',
    },
  });
}

function parseByteRange(
  range: string | null,
  size: number,
): { start: number; end: number } | null | false {
  if (!range) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || (!match[1] && !match[2])) {
    return false;
  }

  let start = match[1] ? Number(match[1]) : 0;
  let end = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
    return false;
  }
  if (!match[1] && match[2]) {
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  }
  if (start > end || start >= size) {
    return false;
  }
  return { start, end: Math.min(end, size - 1) };
}
