import type React from "react";
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { PageErrorBoundary } from "@/components/error-boundary";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";


export const metadata: Metadata = {
  title: "CampusConnect - Your Campus, Connected",
  description:
    "Share resources by semester, track assignments, and connect with your campus community. The all-in-one platform for students.",
  generator: "v0.app",
  icons: {
    icon: [
      {
        url: "/cam_logo.png",
        media: "(prefers-color-scheme: light)",
      },
      {
        url: "/cam_logo.png",
        type: "image/png",
      },
    ],
    apple: "/cam_logo.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1a1a1a" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
  // ✅ PERFORMANCE: Ensure proper viewport for mobile
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="font-sans"
    >
      <body className="font-sans antialiased">
        <ThemeProvider nonce={nonce}>
          <PageErrorBoundary>{children}</PageErrorBoundary>
          <Toaster position="bottom-right" duration={3000} />
        </ThemeProvider>
      </body>
    </html>
  );
}
