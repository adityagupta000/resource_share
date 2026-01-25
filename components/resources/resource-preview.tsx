"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  Download,
  Star,
  Eye,
  Calendar,
  FileText,
  Loader2,
  ExternalLink,
} from "lucide-react";
import type { Resource } from "@/lib/types";
import { format } from "date-fns";
import Link from "next/link";
import { fetchWithCSRF } from "@/lib/csrf";

interface ResourcePreviewProps {
  resource: Resource & {
    profiles?: {
      id: string;
      name: string;
      profile_picture: string | null;
      semester: number | null;
      branch: string | null;
    };
  };
  userId?: string;
}

const categoryColors: Record<string, string> = {
  notes: "bg-chart-1/10 text-chart-1 border-chart-1/20",
  pyq: "bg-chart-2/10 text-chart-2 border-chart-2/20",
  assignment: "bg-chart-3/10 text-chart-3 border-chart-3/20",
  books: "bg-chart-4/10 text-chart-4 border-chart-4/20",
};

export function ResourcePreview({ resource, userId }: ResourcePreviewProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDownload = async () => {
    setIsDownloading(true);
    setError(null);

    try {
      // ✅ fetchWithCSRF automatically includes CSRF token
      const response = await fetchWithCSRF(
        `/api/resources/${resource.id}/download`,
        {
          method: "POST",
        },
      );

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(
          errorData.message || errorData.error || "Download failed",
        );
      }

      const data = await response.json();

      if (data.url) {
        // Trigger download
        const link = document.createElement("a");
        link.href = data.url;
        link.download = data.fileName || "resource";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err) {
      console.error("[Download Error]:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to download file. Please try again.",
      );
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-0">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button asChild variant="ghost" className="gap-2 rounded-lg">
          <Link href="/resources">
            <ArrowLeft className="h-4 w-4" />
            Back to Resources
          </Link>
        </Button>
        <div className="flex gap-2 flex-wrap">
          <Button
            asChild
            variant="outline"
            className="gap-2 rounded-lg bg-transparent"
          >
            <Link href={`/resources/${resource.id}`}>
              <ExternalLink className="h-4 w-4" />
              Details
            </Link>
          </Button>
          <Button
            onClick={handleDownload}
            disabled={isDownloading}
            className="gap-2 rounded-lg"
          >
            {isDownloading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Downloading...
              </>
            ) : (
              <>
                <Download className="h-4 w-4" />
                Download
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Preview Card */}
      <Card className="border-border/50 bg-card/50 rounded-xl">
        <CardContent className="p-4 sm:p-6">
          <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div className="flex-1 space-y-3">
                <div className="flex items-start gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                    <FileText className="h-7 w-7 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <Badge
                      variant="outline"
                      className={`mb-2 rounded-full ${categoryColors[resource.category]}`}
                    >
                      {resource.category.toUpperCase()}
                    </Badge>
                    <h1 className="text-2xl font-bold wrap-words md:text-3xl">
                      {resource.title}
                    </h1>
                    <p className="mt-1 text-muted-foreground">
                      {resource.subject}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {resource.semester && (
                    <Badge variant="secondary" className="rounded-full">
                      Semester {resource.semester}
                    </Badge>
                  )}
                  {resource.branch && (
                    <Badge variant="secondary" className="rounded-full">
                      {resource.branch}
                    </Badge>
                  )}
                  {resource.tags?.map((tag) => (
                    <Badge
                      key={tag}
                      variant="outline"
                      className="bg-transparent rounded-full"
                    >
                      #{tag}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 rounded-lg border border-border/50 bg-background/50 p-4">
                <div className="flex items-center gap-6 text-sm">
                  <div className="flex items-center gap-1">
                    <Star className="h-4 w-4 fill-primary text-primary" />
                    <span className="font-medium">
                      {resource.average_rating?.toFixed(1) || "0.0"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Download className="h-4 w-4" />
                    <span>{resource.downloads}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Eye className="h-4 w-4" />
                    <span>{resource.views}</span>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  PDF •{" "}
                  {resource.file_size
                    ? `${(resource.file_size / 1024 / 1024).toFixed(2)} MB`
                    : "Unknown size"}
                </p>
              </div>
            </div>

            {/* Description */}
            {resource.description && (
              <div className="rounded-lg border border-border/50 bg-background/30 p-4">
                <h3 className="mb-2 font-semibold">Description</h3>
                <p className="text-muted-foreground text-sm wrap-words">
                  {resource.description}
                </p>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="rounded-lg bg-destructive/10 p-4 border border-destructive/20">
                <p className="text-sm text-destructive">{error}</p>
              </div>
            )}

            {/* Preview Area */}
            <div className="rounded-lg border-2 border-dashed border-border/50 bg-muted/20 p-8 sm:p-12">
              <div className="flex flex-col items-center justify-center gap-4 text-center">
                <div className="rounded-full bg-primary/10 p-6">
                  <FileText className="h-12 w-12 text-primary" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold">Document Preview</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Preview functionality coming soon. Download the file to view
                    contents.
                  </p>
                </div>
                <Button
                  onClick={handleDownload}
                  size="lg"
                  disabled={isDownloading}
                  className="rounded-lg"
                >
                  {isDownloading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Downloading...
                    </>
                  ) : (
                    <>
                      <Download className="mr-2 h-4 w-4" />
                      Download Now
                    </>
                  )}
                </Button>
              </div>
            </div>

            {/* Uploader info */}
            <div className="flex flex-col gap-4 rounded-lg border border-border/50 bg-background/30 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20 text-lg font-semibold">
                  {resource.profiles?.name?.charAt(0).toUpperCase() || "U"}
                </div>
                <div>
                  <p className="font-medium">
                    {resource.profiles?.name || "Anonymous"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {resource.profiles?.branch} - Sem{" "}
                    {resource.profiles?.semester}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 text-sm text-muted-foreground">
                <Calendar className="h-4 w-4" />
                {format(new Date(resource.created_at), "MMM d, yyyy")}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
