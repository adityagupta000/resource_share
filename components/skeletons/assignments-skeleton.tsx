import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function AssignmentsSkeleton() {
  return (
    <div className="space-y-6">
      {/* Header skeleton */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <Skeleton className="h-10 w-40 rounded-lg mb-2" />
          <Skeleton className="h-5 w-60 rounded-lg" />
        </div>
        <Skeleton className="h-10 w-32 rounded-lg" />
      </div>

      {/* Stats skeleton */}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Card
            key={i}
            className="rounded-lg border-2 border-sidebar-border p-4"
          >
            <Skeleton className="h-4 w-16 rounded mb-3" />
            <Skeleton className="h-8 w-12 rounded" />
          </Card>
        ))}
      </div>

      {/* Filters skeleton */}
      <Card className="rounded-lg border-2 border-sidebar-border p-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 rounded-lg" />
          ))}
        </div>
      </Card>

      {/* List skeleton */}
      <div className="space-y-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <Card
            key={i}
            className="rounded-lg border-2 border-sidebar-border p-4"
          >
            <Skeleton className="h-6 w-40 rounded mb-3" />
            <Skeleton className="h-4 w-full rounded mb-2" />
            <Skeleton className="h-4 w-32 rounded" />
          </Card>
        ))}
      </div>
    </div>
  );
}
