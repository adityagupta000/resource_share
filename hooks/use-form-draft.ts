"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { getUser } from "@/lib/auth/client";
import { FORM_DRAFT_PREFIX } from "@/lib/form-drafts";

interface UseFormDraftOptions<T> {
  authenticated?: boolean;
  userId?: string;
  persistFields?: (keyof T)[];
}

export function useFormDraft<T extends Record<string, unknown>>(
  formId: string,
  initialData: T,
  options: UseFormDraftOptions<T> = {},
): {
  formData: T;
  setFormData: Dispatch<SetStateAction<T>>;
  clearDraft: () => void;
  resetDraft: () => void;
  ready: boolean;
} {
  const { authenticated = true, userId, persistFields } = options;
  const [formData, updateFormData] = useState(initialData);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const skipNextSave = useRef(false);
  const userModified = useRef(false);
  const initialDataRef = useRef(initialData);
  const fields = persistFields ?? (Object.keys(initialData) as (keyof T)[]);
  const fieldsKey = fields.map(String).join(",");

  const setFormData = useCallback<Dispatch<SetStateAction<T>>>((value) => {
    userModified.current = true;
    updateFormData(value);
  }, []);

  useEffect(() => {
    let active = true;
    setReady(false);

    const resolveDraft = async () => {
      let key: string | null;
      if (!authenticated) {
        key = `${FORM_DRAFT_PREFIX}public:${formId}`;
      } else {
        const id = userId ?? (await getUser()).user?.id;
        key = id ? `${FORM_DRAFT_PREFIX}user:${id}:${formId}` : null;
      }

      if (!active) return;
      setDraftKey(key);

      if (key && !userModified.current) {
        try {
          const serialized = window.sessionStorage.getItem(key);
          if (serialized) {
            const parsed: unknown = JSON.parse(serialized);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              const saved = parsed as Record<string, unknown>;
              const restored = { ...initialDataRef.current };
              for (const field of fieldsKey.split(",").filter(Boolean)) {
                if (Object.prototype.hasOwnProperty.call(saved, field)) {
                  restored[field as keyof T] = saved[field] as T[keyof T];
                }
              }
              updateFormData(restored);
            }
          }
        } catch {
          console.warn("Unable to restore this form draft.");
        }
      }
      setReady(true);
    };

    void resolveDraft();
    return () => {
      active = false;
    };
  }, [authenticated, fieldsKey, formId, userId]);

  useEffect(() => {
    if (!ready || !draftKey) return;
    if (skipNextSave.current) {
      skipNextSave.current = false;
      return;
    }

    const safeDraft: Partial<T> = {};
    for (const field of fieldsKey.split(",").filter(Boolean)) {
      safeDraft[field as keyof T] = formData[field as keyof T];
    }
    try {
      window.sessionStorage.setItem(draftKey, JSON.stringify(safeDraft));
    } catch {
      console.warn("Unable to save this form draft.");
    }
  }, [draftKey, fieldsKey, formData, ready]);

  const clearDraft = useCallback(() => {
    if (!draftKey) return;
    try {
      window.sessionStorage.removeItem(draftKey);
      skipNextSave.current = true;
    } catch {
      console.warn("Unable to clear this form draft.");
    }
  }, [draftKey]);

  const resetDraft = useCallback(() => {
    userModified.current = false;
    updateFormData(initialDataRef.current);
    clearDraft();
  }, [clearDraft]);

  return { formData, setFormData, clearDraft, resetDraft, ready };
}
