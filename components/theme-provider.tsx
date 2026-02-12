"use client";

import * as React from "react";
import {
  ThemeProvider as NextThemesProvider,
  type ThemeProviderProps,
} from "next-themes";

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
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
