"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { fetchWithCSRF } from "@/lib/csrf";
import type { PreviewRole } from "@/lib/preview/session";

type PreviewAction = {
  kind: "upload" | "submit" | "staff";
  label: string;
  triggerElement?: HTMLElement | null;
};

const PREVIEW_BLOCKED_EVENT = "campusconnect:preview-action-blocked";

export function requestPreviewAction(
  kind: PreviewAction["kind"],
  label: string,
  triggerElement?: HTMLElement | null,
) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<PreviewAction>(PREVIEW_BLOCKED_EVENT, {
      detail: { kind, label, triggerElement },
    }),
  );
}

function getActionLabel(path: string): string {
  if (path.includes("/ratings")) return "review";
  if (path.includes("/resources")) return "resource update";
  if (path.includes("/assignments")) return "assignment";
  if (path.includes("/lost-items") || path.includes("/claims")) {
    return "Lost & Found update";
  }
  if (path.includes("/feedback")) return "feedback";
  if (path.includes("/messages")) return "message";
  if (path.includes("/profile")) return "profile update";
  return "submission";
}

function isStaffAction(path: string, method: string): boolean {
  return (
    path.startsWith("/api/admin/") ||
    (["PATCH", "DELETE"].includes(method) &&
      (/^\/api\/resources\/[^/]+$/.test(path) ||
        /^\/api\/lost-items\/[^/]+$/.test(path)))
  );
}

function isSilentPreviewWrite(path: string): boolean {
  return (
    path.includes("/analytics/") ||
    /\/resources\/[^/]+\/view$/.test(path) ||
    path.startsWith("/api/preview/")
  );
}

export function PreviewProvider({
  role,
  hasRealSession,
  isPreview,
  children,
}: {
  role: PreviewRole;
  hasRealSession: boolean;
  isPreview: boolean;
  children: ReactNode;
}) {
  const [action, setAction] = useState<PreviewAction | null>(null);
  const actionOpenRef = useRef(false);
  const actionTriggerRef = useRef<HTMLElement | null>(null);

  const showAction = useCallback(
    (nextAction: PreviewAction, fallbackTrigger?: HTMLElement | null) => {
      if (!actionOpenRef.current) {
        const activeElement =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        actionTriggerRef.current =
          fallbackTrigger?.isConnected
            ? fallbackTrigger
            : activeElement && activeElement !== document.body
              ? activeElement
              : null;
        actionOpenRef.current = true;
      }
      setAction(nextAction);
    },
    [],
  );
  const dismissAction = useCallback(() => {
    actionOpenRef.current = false;
    setAction(null);
  }, []);

  useEffect(() => {
    if (!isPreview) return;

    const onBlocked = (event: Event) => {
      const detail = (event as CustomEvent<PreviewAction>).detail;
      if (detail) showAction(detail, detail.triggerElement);
    };
    window.addEventListener(PREVIEW_BLOCKED_EVENT, onBlocked);

    const fileInputFor = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return null;
      if (
        target instanceof HTMLInputElement &&
        target.type.toLowerCase() === "file"
      ) {
        return target;
      }
      const label = target.closest("label");
      const control = label instanceof HTMLLabelElement ? label.control : null;
      return control instanceof HTMLInputElement &&
        control.type.toLowerCase() === "file"
        ? control
        : null;
    };
    const preventFilePicker = (event: Event) => {
      const fileInput = fileInputFor(event.target);
      if (!fileInput) return;
      event.preventDefault();
      event.stopPropagation();
      showAction(
        { kind: "upload", label: "file upload" },
        event.target instanceof HTMLElement ? event.target : fileInput,
      );
    };
    const preventFileChange = (event: Event) => {
      if (!fileInputFor(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      showAction({ kind: "upload", label: "file upload" });
    };
    const preventFileDrop = (event: DragEvent) => {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      event.stopPropagation();
      showAction({ kind: "upload", label: "file upload" });
    };
    const preventSubmission = (event: Event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const hasFileInput = form.querySelector('input[type="file"]') !== null;
      if (!hasFileInput && form.method.toLowerCase() === "get") return;
      event.preventDefault();
      event.stopPropagation();
      const isStaff =
        role !== "student" &&
        (form.action.includes("/admin") ||
          window.location.pathname.startsWith("/admin"));
      showAction({
        kind: hasFileInput ? "upload" : isStaff ? "staff" : "submit",
        label: hasFileInput ? "file upload" : getActionLabel(form.action),
      });
    };
    document.addEventListener("click", preventFilePicker, true);
    document.addEventListener("change", preventFileChange, true);
    document.addEventListener("drop", preventFileDrop, true);
    document.addEventListener("submit", preventSubmission, true);

    const originalFetch = window.fetch;
    const previewFetch: typeof window.fetch = async (input, init) => {
      const requestUrl =
        input instanceof Request ? input.url : String(input);
      const url = new URL(requestUrl, window.location.href);
      const method = (
        init?.method || (input instanceof Request ? input.method : "GET")
      ).toUpperCase();
      const isMutation = !["GET", "HEAD", "OPTIONS"].includes(method);
      if (
        !isMutation ||
        url.pathname === "/api/preview/exit" ||
        url.pathname === "/api/preview/start"
      ) {
        return originalFetch.call(window, input, init);
      }

      if (!isSilentPreviewWrite(url.pathname)) {
        const kind =
          isStaffAction(url.pathname, method)
            ? "staff"
            : url.pathname.startsWith("/api/upload")
              ? "upload"
              : "submit";
        window.dispatchEvent(
          new CustomEvent<PreviewAction>(PREVIEW_BLOCKED_EVENT, {
            detail: {
              kind,
              label: kind === "staff" ? "staff action" : getActionLabel(url.pathname),
            },
          }),
        );
      }

      return new Response(
        JSON.stringify({ error: "This action is unavailable in preview mode." }),
        {
          status: 403,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "private, no-store",
          },
        },
      );
    };
    window.fetch = previewFetch;

    const originalSendBeacon = navigator.sendBeacon?.bind(navigator);
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      writable: true,
      value: () => false,
    });

    return () => {
      window.removeEventListener(PREVIEW_BLOCKED_EVENT, onBlocked);
      document.removeEventListener("click", preventFilePicker, true);
      document.removeEventListener("change", preventFileChange, true);
      document.removeEventListener("drop", preventFileDrop, true);
      document.removeEventListener("submit", preventSubmission, true);
      if (window.fetch === previewFetch) {
        window.fetch = originalFetch;
      }
      if (originalSendBeacon) {
        Object.defineProperty(navigator, "sendBeacon", {
          configurable: true,
          writable: true,
          value: originalSendBeacon,
        });
      } else {
        Reflect.deleteProperty(navigator, "sendBeacon");
      }
    };
  }, [isPreview, role, showAction]);

  const leavePreview = async (destination: string) => {
    try {
      const response = await fetchWithCSRF("/api/preview/exit", {
        method: "POST",
      });
      if (!response.ok) {
        throw new Error("Could not exit preview mode.");
      }
      window.location.assign(destination);
    } catch {
      setAction({
        kind: "submit",
        label: "exit preview",
      });
    }
  };

  const isStaff = action?.kind === "staff";
  const title = isStaff
    ? "Staff action unavailable in preview"
    : action?.kind === "upload"
      ? "Upload files to your workspace"
      : "Submission unavailable in preview";
  const message = isStaff
    ? "You can review this screen in preview mode. Only authorized staff can make changes."
    : action?.kind === "upload"
      ? "Create an account or sign in to upload files to your workspace."
      : `You’re exploring a preview. Create an account or sign in to submit this ${action?.label || "item"}.`;

  return (
    <>
      {children}
      <Dialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!open) {
            dismissAction();
          }
        }}
      >
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
          onCloseAutoFocus={(event) => {
            const trigger = actionTriggerRef.current;
            if (trigger?.isConnected) {
              event.preventDefault();
              trigger.focus({ preventScroll: true });
            }
            actionTriggerRef.current = null;
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{message}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col-reverse sm:flex-row">
            {hasRealSession ? (
              <Button
                type="button"
                onClick={() => void leavePreview("/dashboard")}
              >
                Return to my workspace
              </Button>
            ) : isStaff ? (
              <Button
                type="button"
                variant="outline"
                onClick={dismissAction}
              >
                Keep exploring
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void leavePreview("/auth/login")}
                >
                  Sign in
                </Button>
                <Button
                  type="button"
                  onClick={() => void leavePreview("/auth/sign-up")}
                >
                  Create an account
                </Button>
              </>
            )}
            {(!isStaff || hasRealSession) && (
              <Button
                type="button"
                variant="ghost"
                onClick={dismissAction}
              >
                Keep exploring
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
