export function getUploaderDisplayName(
  uploadedBy: string | null,
  profileName?: string | null,
): string {
  if (uploadedBy === null) {
    return "Past user";
  }

  return profileName || "Anonymous";
}
