import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function DashboardSkeleton() {
  return (
    <div className="space-y-8">
      {/* Header skeleton */}
      <div>
        <Skeleton className="h-10 w-64 rounded-lg mb-2" />
        <Skeleton className="h-5 w-80 rounded-lg" />
      </div>

      {/* Stats skeleton */}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card
            key={i}
            className="rounded-lg border-2 border-sidebar-border p-6"
          >
            <Skeleton className="h-4 w-20 rounded mb-3" />
            <Skeleton className="h-8 w-32 rounded" />
          </Card>
        ))}
      </div>

      {/* Main content skeleton */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          {/* Recent activity skeleton */}
          <Card className="rounded-lg border-2 border-sidebar-border p-6">
            <Skeleton className="h-6 w-40 rounded mb-4" />
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton
                key={i}
                className="h-16 w-full rounded mb-4 last:mb-0"
              />
            ))}
          </Card>

          {/* Upcoming deadlines skeleton */}
          <Card className="rounded-lg border-2 border-sidebar-border p-6">
            <Skeleton className="h-6 w-40 rounded mb-4" />
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton
                key={i}
                className="h-12 w-full rounded mb-4 last:mb-0"
              />
            ))}
          </Card>
        </div>

        {/* Quick actions skeleton */}
        <Card className="rounded-lg border-2 border-sidebar-border p-6 h-fit">
          <Skeleton className="h-6 w-32 rounded mb-4" />
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full rounded mb-3 last:mb-0" />
          ))}
        </Card>
      </div>
    </div>
  );
}
