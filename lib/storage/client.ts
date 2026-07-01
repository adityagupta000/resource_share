/**
 * Client-side file upload utility
 * Replaces Supabase Storage client with local API calls
 */

/**
 * Upload file to server
 */
export async function uploadFile(
  file: File,
  type: 'resource' | 'image'
): Promise<{ filePath: string; publicUrl: string; fileName: string }> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('type', type);

  const response = await fetch('/api/upload', {
    method: 'POST',
    body: formData,
    credentials: 'include', // Include session cookie
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Upload failed');
  }

  const result = await response.json();
  return result.data;
}

/**
 * Delete file from server
 */
export async function deleteFile(filePath: string): Promise<void> {
  const response = await fetch(`/api/upload?path=${encodeURIComponent(filePath)}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Delete failed');
  }
}

/**
 * Get public URL for uploaded file
 */
export function getPublicUrl(filePath: string): string {
  return filePath.startsWith('/') ? filePath : `/uploads/${filePath}`;
}
