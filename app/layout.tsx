import type React from "react";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { PageErrorBoundary } from "@/components/error-boundary";
import { ThemeProvider } from "@/components/theme-provider";

const _geist = Geist({ subsets: ["latin"] });
const _geistMono = Geist_Mono({ subsets: ["latin"] });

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
        type: "image/svg+xml",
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
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased">
        <ThemeProvider>
          <PageErrorBoundary>{children}</PageErrorBoundary>
        </ThemeProvider>
      </body>
    </html>
  );
}
