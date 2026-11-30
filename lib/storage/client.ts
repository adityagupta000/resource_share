/**
 * Client-side file upload utility
 * Replaces Supabase Storage client with local API calls
 */

/**
 * Upload file to server
 */
import { fetchWithCSRF } from "@/lib/csrf";
import { getApiFieldErrors } from "@/lib/api-field-errors";

export interface UploadedFile {
  assetId: string;
  reference: string;
  fileName: string;
  fileSize: number;
  fileType: string;
}

export class FileUploadError extends Error {
  constructor(
    message: string,
    readonly fieldErrors: Record<string, string>,
  ) {
    super(message);
    this.name = "FileUploadError";
  }
}

export async function uploadFile(
  file: File,
  type: 'resource' | 'image'
): Promise<UploadedFile> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('type', type);

  const response = await fetchWithCSRF('/api/upload', {
    method: 'POST',
    body: formData,
    credentials: 'include', // Include session cookie
  });

  if (!response.ok) {
    const error = await response.json();
    throw new FileUploadError(
      error.error || "Upload failed",
      getApiFieldErrors(error),
    );
  }

  const result = await response.json();
  const uploaded = result?.data as Partial<UploadedFile> | undefined;
  if (
    !uploaded ||
    typeof uploaded.assetId !== "string" ||
    typeof uploaded.reference !== "string" ||
    typeof uploaded.fileName !== "string" ||
    typeof uploaded.fileSize !== "number" ||
    typeof uploaded.fileType !== "string" ||
    uploaded.reference !== `/api/files/${uploaded.assetId}`
  ) {
    throw new Error("Upload response was invalid");
  }
  return {
    assetId: uploaded.assetId,
    reference: uploaded.reference,
    fileName: uploaded.fileName,
    fileSize: uploaded.fileSize,
    fileType: uploaded.fileType,
  };
}

/**
 * Delete file from server
 */
export async function deleteFile(fileId: string): Promise<void> {
  const response = await fetchWithCSRF(`/api/upload?fileId=${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Delete failed');
  }
}
