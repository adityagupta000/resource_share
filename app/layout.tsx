import type React from "react";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PageErrorBoundary } from "@/components/error-boundary";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";


export const metadata: Metadata = {
  title: "CampusConnect - Your Campus, Connected",
  description:
    "Share resources by semester, track assignments, and connect with your campus community. The all-in-one platform for students.",
  generator: "v0.app",
  // ✅ PERFORMANCE: Prioritize LCP image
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
  // ✅ PERFORMANCE: Preconnect to Supabase domain
  other: {
    preconnect: "https://cdn.jsdelivr.net",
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="font-sans"
    >
      {/* ✅ PERFORMANCE: Add preconnect for external resources */}
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link rel="dns-prefetch" href="https://api.supabase.co" />
      </head>
      <body className="font-sans antialiased">
        <ThemeProvider>
          <PageErrorBoundary>{children}</PageErrorBoundary>
          <Toaster position="bottom-right" duration={3000} />
        </ThemeProvider>
      </body>
    </html>
  );
}
