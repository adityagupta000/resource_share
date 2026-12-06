"use client";

import { useState } from "react";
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
  AlertCircle,
} from "lucide-react";
import type { Resource } from "@/lib/types";
import { getUploaderDisplayName } from "@/lib/resources/uploader-label";
import { format } from "date-fns";
import Link from "next/link";
import { fetchWithCSRF } from "@/lib/csrf";
import dynamic from "next/dynamic"; // ✅ Import dynamic
import { ThemeToggle } from "@/components/theme-toggle";

// ✅ Dynamically import PDFViewer with SSR disabled
const PDFViewer = dynamic(
  () => import("./pdf-viewer").then((mod) => mod.PDFViewer),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-col items-center justify-center py-20 space-y-4">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Loading PDF viewer...</p>
      </div>
    ),
  },
);

interface ResourcePreviewProps {
  resource: Resource & {
    profile_name?: string | null;
    profile_branch?: string | null;
    profile_semester?: number | null;
    profiles?: {
      id: string;
      name: string;
      profile_picture: string | null;
      semester: number | null;
      branch: string | null;
    };
  };
  previewUrl?: string;
}

const categoryColors: Record<string, string> = {
  notes: "bg-chart-1/10 text-chart-1 border-chart-1/20",
  pyq: "bg-chart-2/10 text-chart-2 border-chart-2/20",
  assignment: "bg-chart-3/10 text-chart-3 border-chart-3/20",
  books: "bg-chart-4/10 text-chart-4 border-chart-4/20",
};

export function ResourcePreview({
  resource,
  previewUrl,
}: ResourcePreviewProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uploaderName = getUploaderDisplayName(
    resource.uploaded_by,
    resource.profile_name || resource.profiles?.name,
  );

  // Safe file name extraction
  const getFileName = (): string => {
    if ("file_name" in resource && resource.file_name) {
      return resource.file_name;
    }

    try {
      const urlParts = resource.file_url.split("/");
      const fileName = urlParts[urlParts.length - 1];
      return decodeURIComponent(fileName);
    } catch {
      return `${resource.title}.pdf`;
    }
  };

  // Safe PDF detection
  const isPDF =
    resource.file_type === "application/pdf" ||
    getFileName().toLowerCase().endsWith(".pdf");

  const resolvedPreviewUrl =
    previewUrl || `/api/resources/${resource.id}/preview`;

  const handleDownload = async () => {
    setIsDownloading(true);
    setError(null);

    try {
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

      // ✅ Check if response is JSON (fallback mode) or file blob
      const contentType = response.headers.get("Content-Type");

      if (contentType?.includes("application/json")) {
        // Fallback mode: got URL instead of file
        const data = await response.json();

        if (data.url) {
          const link = document.createElement("a");
          link.href = data.url;
          link.download = data.fileName || getFileName();
          link.target = "_blank"; // Open in new tab as fallback
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
        }
      } else {
        // ✅ Direct file download
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = getFileName();
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        // Clean up the blob URL
        setTimeout(() => window.URL.revokeObjectURL(url), 100);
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
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Button asChild variant="ghost" className="gap-2 rounded-lg">
          <Link href="/resources">
            <ArrowLeft className="h-4 w-4" />
            Back to Resources
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            asChild
            variant="outline"
            className="gap-2 rounded-lg bg-transparent"
          >
            <Link href={`/resources/${resource.id}`}>
              <ExternalLink className="h-4 w-4" />
              Details & Reviews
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

      {/* Resource Info Card */}
      <Card className="border-border/50 bg-card/50 rounded-xl">
        <CardContent className="p-4 sm:p-6">
          <div className="space-y-6">
            {/* Header Info */}
            <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
              <div className="flex-1 space-y-3">
                <div className="flex items-start gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                    <FileText className="h-7 w-7 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <Badge
                      variant="outline"
                      className={`mb-2 rounded-full ${categoryColors[resource.category]}`}
                    >
                      {resource.category.toUpperCase()}
                    </Badge>
                    <div className="flex items-start justify-between gap-3">
                      <h1 className="min-w-0 break-words text-2xl font-bold md:text-3xl">
                        {resource.title}
                      </h1>
                      <ThemeToggle />
                    </div>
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
                      {resource.average_rating ? Number(resource.average_rating).toFixed(1) : "0.0"}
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
                  {resource.file_type?.split("/")[1]?.toUpperCase() || "PDF"} •{" "}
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
              <div className="rounded-lg bg-destructive/10 p-4 border border-destructive/20 flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-destructive mt-0.5 shrink-0" />
                <p className="text-sm text-destructive">{error}</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Preview Section */}
      <Card className="border-border/50 bg-card/50 rounded-xl">
        <CardContent className="p-4 sm:p-6">
          {isPDF ? (
            <PDFViewer
              fileUrl={resolvedPreviewUrl}
              onDownload={handleDownload}
            />
          ) : (
            <div className="rounded-lg border-2 border-dashed border-border/50 bg-muted/20 p-8 sm:p-12">
              <div className="flex flex-col items-center justify-center gap-4 text-center">
                <div className="rounded-full bg-primary/10 p-6">
                  <FileText className="h-12 w-12 text-primary" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold">
                    Preview Not Available
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Preview is only available for PDF files. Download the file
                    to view contents.
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    File type: {resource.file_type || "Unknown"}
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
                      Download File
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Uploader Info */}
      <Card className="border-border/50 bg-card/50 rounded-xl">
        <CardContent className="p-4 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border/50 bg-background/30 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20 text-lg font-bold">
                {uploaderName.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="font-medium">
                  {uploaderName}
                </p>
                <p className="text-xs text-muted-foreground">
                  {resource.uploaded_by === null
                    ? "Past user"
                    : resource.profile_branch || resource.profiles?.branch
                      ? `${resource.profile_branch || resource.profiles?.branch} - Sem ${
                          resource.profile_semester || resource.profiles?.semester || ""
                        }`
                      : "Student"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <Calendar className="h-4 w-4" />
              {format(new Date(resource.created_at), "MMM d, yyyy")}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
