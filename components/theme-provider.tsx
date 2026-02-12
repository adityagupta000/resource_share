"use client";

import * as React from "react";
import {
  ThemeProvider as NextThemesProvider,
  type ThemeProviderProps,
} from "next-themes";
import { useEffect } from "react";

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  // ✅ PERFORMANCE: Initialize web vitals monitoring on client
  useEffect(() => {
    // Dynamically import to avoid blocking rendering
    import("@/lib/web-vitals").then(({ initializeWebVitals }) => {
      initializeWebVitals();
    });
  }, []);

  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange={false}
      storageKey="theme"
      themes={["light", "dark"]}
      forcedTheme={undefined}
      enableColorScheme={false}
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}
