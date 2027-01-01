import Link from "next/link";
import type { AdminTab } from "@/lib/admin-tabs";

export function AdminListPagination({ tab, search, previous, next, empty, preview }: {
  tab: AdminTab;
  search: string;
  previous: string | null;
  next: string | null;
  empty: boolean;
  preview: boolean;
}) {
  const url = (cursor?: string) => {
    const params = new URLSearchParams({ tab });
    if (search) params.set("q", search);
    if (cursor) params.set("cursor", cursor);
    return `/admin?${params}`;
  };
  return (
    <div className="space-y-4">
      {preview ? <p className="text-sm text-muted-foreground">Preview uses a fixed sample. Dataset search is available in the live workspace.</p> : (
        <form key={`${tab}:${search}`} action="/admin" method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="tab" value={tab} />
          <label className="grid gap-1 text-sm">
            Search all records in this tab
            <input name="q" defaultValue={search} maxLength={160} className="rounded-md border bg-background px-3 py-2" />
          </label>
          <button type="submit" className="rounded-md border px-3 py-2 text-sm">Search records</button>
        </form>
      )}
      <p className="text-sm text-muted-foreground">Management filters above apply to the current page.</p>
      <nav aria-label="Admin list pagination" className="flex items-center gap-4 text-sm">
        {previous && <Link href={url(previous)}>Previous page</Link>}
        {next && <Link href={url(next)}>Next page</Link>}
        {(empty || previous) && <Link href={url()}>First page</Link>}
        {empty && <span role="status">No matching records.</span>}
      </nav>
    </div>
  );
}
