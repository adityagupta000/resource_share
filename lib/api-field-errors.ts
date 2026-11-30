export function getApiFieldErrors(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || !("fieldErrors" in value)) {
    return {};
  }

  const fieldErrors = (value as { fieldErrors?: unknown }).fieldErrors;
  if (!fieldErrors || typeof fieldErrors !== "object") return {};

  return Object.fromEntries(
    Object.entries(fieldErrors).flatMap(([field, messages]) => {
      const message = Array.isArray(messages)
        ? messages.find((item): item is string => typeof item === "string")
        : messages;
      return typeof message === "string" ? [[field, message]] : [];
    }),
  );
}
