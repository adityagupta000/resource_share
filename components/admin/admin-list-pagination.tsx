"use client";

import { useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import Link from "next/link";
import type { AdminTab } from "@/lib/admin-tabs";

const subscribe = () => () => {};
const hydratedSnapshot = () => true;
const serverSnapshot = () => false;

export function AdminListSearchInput(props: ComponentProps<typeof Input>) {
  // Prevent text entered into the streamed HTML from being lost during hydration.
  const hydrated = useSyncExternalStore(subscribe, hydratedSnapshot, serverSnapshot);
  return <Input {...props} disabled={!hydrated || props.disabled} />;
}

export function AdminListSearch({ tab, search, preview, className, children }: {
  tab: AdminTab;
  search: string;
  preview: boolean;
  className: string;
  children: ReactNode;
}) {
  return (
    <form key={`${tab}:${search}`} action="/admin" method="get" className={className}>
      <input type="hidden" name="tab" value={tab} />
      {children}
      {search && !preview && (
        <Link href={`/admin?${new URLSearchParams({ tab })}`} aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded bg-background px-1 text-xs underline focus-visible:outline-2">
          Clear
        </Link>
      )}
      {preview && <span className="sr-only">Preview uses a fixed sample. Dataset search is available in the live workspace.</span>}
    </form>
  );
}

export function AdminListPagination({ tab, search, previous, next, empty }: {
  tab: AdminTab;
  search: string;
  previous: string | null;
  next: string | null;
  empty: boolean;
}) {
  const url = (cursor?: string) => {
    const params = new URLSearchParams({ tab });
    if (search) params.set("q", search);
    if (cursor) params.set("cursor", cursor);
    return `/admin?${params}`;
  };
  return (
    <div className="space-y-4">
      <nav aria-label="Admin list pagination" className="flex items-center gap-4 text-sm">
        {previous && <Link href={url(previous)}>Previous page</Link>}
        {next && <Link href={url(next)}>Next page</Link>}
        {(empty || previous) && <Link href={url()}>First page</Link>}
        {empty && <span role="status">No matching records.</span>}
      </nav>
    </div>
  );
}
