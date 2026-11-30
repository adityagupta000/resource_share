"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  FileText,
  Download,
  Star,
  Eye,
  User,
  Calendar,
  ExternalLink,
} from "lucide-react";
import type { Resource } from "@/lib/types";
import { getUploaderDisplayName } from "@/lib/resources/uploader-label";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

interface ResourceListProps {
  resources: (Resource & {
    profiles?: { name: string; profile_picture: string | null };
    profile_name?: string | null;
  })[];
  currentPage: number;
  pageSize: number;
  totalCount: number;
}

const categoryColors: Record<string, string> = {
  notes: "bg-chart-1/10 text-chart-1 border-chart-1/20",
  pyq: "bg-chart-2/10 text-chart-2 border-chart-2/20",
  assignment: "bg-chart-3/10 text-chart-3 border-chart-3/20",
  books: "bg-chart-4/10 text-chart-4 border-chart-4/20",
};

const categoryLabels: Record<string, string> = {
  notes: "Notes",
  pyq: "PYQ",
  assignment: "Assignment",
  books: "Book",
};

export function ResourceList({
  resources,
  currentPage,
  pageSize,
  totalCount,
}: ResourceListProps) {
  const searchParams = useSearchParams();
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const getPageHref = (page: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    return `/resources?${params.toString()}`;
  };

  if (resources.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border p-12">
        <FileText className="h-12 w-12 text-muted-foreground/50" />
        <h3 className="mt-4 text-lg font-semibold">No resources found</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Try adjusting your filters or upload a new resource
        </p>
        <Button asChild className="mt-4 rounded-lg">
          <Link href="/resources/upload">Upload Resource</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Resource Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {resources.map((resource) => (
          <Card
            key={resource.id}
            className="group rounded-xl border-border/50 bg-card/50 transition-all hover:border-primary/50 hover:shadow-lg"
          >
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                  <FileText className="h-5 w-5 text-primary" />
                </div>
                <Badge
                  variant="outline"
                  className={`rounded-full ${
                    categoryColors[resource.category]
                  }`}
                >
                  {categoryLabels[resource.category]}
                </Badge>
              </div>

              <div className="mt-4">
                <Link
                  href={`/resources/${resource.id}`}
                  className="block"
                >
                  <h3 className="line-clamp-2 font-semibold transition-colors group-hover:text-primary">
                    {resource.title}
                  </h3>
                </Link>
                <p className="mt-1 text-sm text-muted-foreground">
                  {resource.subject}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {resource.semester && (
                  <Badge variant="secondary" className="rounded-full text-xs">
                    Sem {resource.semester}
                  </Badge>
                )}
                {resource.branch && (
                  <Badge variant="secondary" className="rounded-full text-xs">
                    {resource.branch}
                  </Badge>
                )}
              </div>

              <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
                <div className="flex items-center gap-1">
                  <Star className="h-3 w-3 fill-primary text-primary" />
                  {resource.average_rating ? Number(resource.average_rating).toFixed(1) : "0.0"}
                </div>
                <div className="flex items-center gap-1">
                  <Download className="h-3 w-3" />
                  {resource.downloads}
                </div>
                <div className="flex items-center gap-1">
                  <Eye className="h-3 w-3" />
                  {resource.views}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border/50 pt-4">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <User className="h-3 w-3" />
                  <span className="truncate">
                    {getUploaderDisplayName(
                      resource.uploaded_by,
                      resource.profile_name || resource.profiles?.name,
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Calendar className="h-3 w-3" />
                  {formatDistanceToNow(new Date(resource.created_at), {
                    addSuffix: true,
                  })}
                </div>
              </div>

              <Button
                asChild
                variant="outline"
                size="sm"
                className="mt-3 w-full rounded-lg bg-transparent"
              >
                <Link href={`/resources/${resource.id}`}>
                  <ExternalLink className="mr-2 h-3 w-3" />
                  View Details
                </Link>
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Showing {(currentPage - 1) * pageSize + 1} to{" "}
            {Math.min(currentPage * pageSize, totalCount)} of {totalCount}{" "}
            resources
          </p>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm" disabled={currentPage === 1}>
              <Link href={getPageHref(currentPage - 1)}>Previous</Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="sm"
              disabled={currentPage === totalPages}
            >
              <Link href={getPageHref(currentPage + 1)}>Next</Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
