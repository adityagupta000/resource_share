export const PRIVATE_FILE_REFERENCE_PATTERN =
  /^\/api\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function getFileIdFromReference(reference: string | null): string | null {
  if (!reference) return null;
  return PRIVATE_FILE_REFERENCE_PATTERN.exec(reference)?.[1] ?? null;
}

export function getPrivateFileReference(value: unknown): string | null {
  return typeof value === "string" &&
    PRIVATE_FILE_REFERENCE_PATTERN.test(value)
    ? value
    : null;
}
