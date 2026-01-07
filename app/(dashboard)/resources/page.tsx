import { createClient } from "@/lib/supabase/server";
import { getCachedResources } from "@/lib/cache";
import { ResourceList } from "@/components/resources/resource-list";
import { ResourceFilters } from "@/components/resources/resource-filters";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";

export const revalidate = 300; // Revalidate every 5 minutes

export default async function ResourcesPage({
  searchParams,
}: {
  searchParams: Promise<{
    category?: string;
    semester?: string;
    branch?: string;
    search?: string;
  }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();

  const resources = await getCachedResources(supabase, {
    category: params.category,
    semester: params.semester,
    branch: params.branch,
    search: params.search,
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Resources</h1>
          <p className="text-muted-foreground">
            Browse and download study materials shared by your peers.
          </p>
        </div>
        <Button asChild>
          <Link href="/resources/upload">
            <Plus className="mr-2 h-4 w-4" />
            Upload Resource
          </Link>
        </Button>
      </div>

      {/* Filters */}
      <ResourceFilters />

      <Suspense fallback={<ResourcesSkeleton />}>
        <ResourceList resources={resources || []} />
      </Suspense>
    </div>
  );
}

function ResourcesSkeleton() {
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-64 rounded-lg" />
      ))}
    </div>
  );
}
