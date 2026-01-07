import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function AdminSkeleton() {
  return (
    <div className="space-y-6">
      {/* Header skeleton */}
      <div>
        <Skeleton className="h-10 w-48 rounded-lg mb-2" />
        <Skeleton className="h-5 w-64 rounded-lg" />
      </div>

      {/* Stats skeleton */}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <Card
            key={i}
            className="rounded-lg border-2 border-sidebar-border p-6"
          >
            <Skeleton className="h-4 w-24 rounded mb-3" />
            <Skeleton className="h-8 w-16 rounded" />
          </Card>
        ))}
      </div>

      {/* Tabs skeleton */}
      <div className="space-y-6">
        <div className="flex gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-20 rounded-lg" />
          ))}
        </div>

        {/* Table skeleton */}
        <Card className="rounded-lg border-2 border-sidebar-border overflow-hidden">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="border-b border-sidebar-border p-4 flex gap-4"
            >
              <Skeleton className="h-6 w-32 rounded" />
              <Skeleton className="h-6 w-40 rounded" />
              <Skeleton className="h-6 w-24 rounded" />
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
