"use client";

import { useEffect } from "react";

export function AuthPageSessionRedirect() {
  useEffect(() => {
    let active = true;

    const redirectIfSessionIsValid = async () => {
      try {
        const response = await fetch("/api/auth/session", {
          credentials: "include",
          cache: "no-store",
        });
        if (active && response.ok) {
          window.location.replace("/dashboard");
        }
      } catch {
        // A temporary session-check failure should not block the auth page.
      }
    };

    void redirectIfSessionIsValid();
    window.addEventListener("pageshow", redirectIfSessionIsValid);
    return () => {
      active = false;
      window.removeEventListener("pageshow", redirectIfSessionIsValid);
    };
  }, []);

  return null;
}
