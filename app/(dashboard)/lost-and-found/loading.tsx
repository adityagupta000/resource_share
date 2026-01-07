export default function Loading() {
  return (
    <div className="space-y-6">
      {/* Header skeleton */}
      <div className="h-32 rounded-xl bg-sidebar-accent animate-pulse"></div>

      {/* Filters skeleton */}
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-10 rounded-lg bg-sidebar-accent animate-pulse"></div>
        ))}
      </div>

      {/* Items grid skeleton */}
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="space-y-3">
            <div className="h-40 rounded-lg bg-sidebar-accent animate-pulse"></div>
            <div className="h-4 rounded bg-sidebar-accent animate-pulse"></div>
            <div className="h-4 rounded bg-sidebar-accent animate-pulse w-2/3"></div>
          </div>
        ))}
      </div>
    </div>
  )
}
