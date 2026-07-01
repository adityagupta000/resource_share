import type React from "react";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { Sidebar } from "@/components/dashboard/sidebar";

// ✅ PERFORMANCE: Cache layout for 5 minutes
export const revalidate = 300;

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Get authenticated user
  const { user, error } = await getUser();

  if (error || !user) {
    redirect("/auth/signin");
  }

  // PERFORMANCE: Select only necessary fields to reduce data transfer (LCP optimization)
  const profileResult = await query(
    "SELECT id, name, branch, semester, role FROM profiles WHERE id = $1",
    [user.id]
  );

  const profile = profileResult.rows[0];

  return (
    <div className="min-h-svh bg-background">
      <Sidebar profile={profile as any} />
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
