import type React from "react";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { performance } from "node:perf_hooks";
import { getDashboardProfile, getUser } from "@/lib/auth/server";
import { Sidebar } from "@/components/dashboard/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { isSafeRequestId, logger } from "@/lib/logger";

// ✅ PERFORMANCE: Cache layout for 5 minutes
export const revalidate = 300;

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const requestHeaders = await headers();
  const requestId = requestHeaders.get("x-request-id");
  const telemetryHeader = requestHeaders.get("x-telemetry-route");
  const telemetryRequestId = isSafeRequestId(requestId)
    ? requestId
    : undefined;
  const telemetryRoute =
    telemetryHeader === "resource_search" ||
    telemetryHeader === "resource_detail" ||
    telemetryHeader === "admin_dashboard"
      ? telemetryHeader
      : undefined;
  const shouldMeasure = telemetryRequestId !== undefined && telemetryRoute !== undefined;
  const startedAt = performance.now();

  // Get authenticated user
  const { user, error } = shouldMeasure
    ? await getUser(telemetryRequestId, telemetryRoute)
    : await getUser();

  if (error || !user) {
    redirect("/auth/login");
  }

  const profile = shouldMeasure
    ? await getDashboardProfile(
        user.id,
        telemetryRequestId,
        telemetryRoute,
      )
    : await getDashboardProfile(user.id);

  if (shouldMeasure) {
    logger.info(`performance.${telemetryRoute}.layout_complete`, {
      requestId: telemetryRequestId,
      route: telemetryRoute,
      serverElapsedMs: Number((performance.now() - startedAt).toFixed(3)),
      queryCount: 2,
    });
  }

  return (
    <div className="min-h-svh bg-background">
      <Sidebar profile={profile as any} />
      <header className="flex h-14 items-center justify-end px-4">
        <ThemeToggle />
      </header>
      {/* Responsive main content area */}
      <main className="pl-0 md:pl-16 transition-all duration-300">
        {/* PERFORMANCE: Reserve vertical space for layout stability */}
        <div className="w-full container mx-auto px-3 py-4 sm:px-4 sm:py-6 md:px-6 lg:px-8 lg:py-8 max-w-full">
          {children}
        </div>
      </main>
    </div>
  );
}
