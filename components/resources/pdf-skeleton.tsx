export function PDFSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="flex items-center justify-between rounded-lg border border-border/50 bg-background/50 p-4">
        <div className="h-10 w-48 bg-muted rounded" />
        <div className="h-10 w-32 bg-muted rounded" />
      </div>
      <div className="h-150 rounded-lg border-2 border-border/50 bg-muted/20" />
    </div>
  );
}
