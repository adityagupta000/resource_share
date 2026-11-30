"use client";

export const FORM_DRAFT_PREFIX = "campusconnect:form-draft:";

export function clearFormDrafts(): void {
  try {
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(FORM_DRAFT_PREFIX)) {
        window.sessionStorage.removeItem(key);
      }
    }
  } catch {
    console.warn("Unable to clear saved form drafts.");
  }
}
