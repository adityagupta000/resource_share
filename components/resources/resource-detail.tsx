"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ArrowLeft, Download, Star, Calendar, FileText, Loader2 } from "lucide-react"
import type { Resource, Rating } from "@/lib/types"
import { getUploaderDisplayName } from "@/lib/resources/uploader-label"
import { format } from "date-fns"
import Link from "next/link"
import { fetchWithCSRF } from "@/lib/csrf"
import dynamic from "next/dynamic"
import { ThemeToggle } from "@/components/theme-toggle"

// Dynamically import PDFViewer with SSR disabled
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
)

interface ResourceDetailProps {
  resource: Resource & {
    profile_name?: string | null
    profile_branch?: string | null
    profile_semester?: number | null
    profiles?: {
      id: string
      name: string
      profile_picture: string | null
      semester: number | null
      branch: string | null
    }
  }
  ratings: (Rating & { profiles?: { name: string; profile_picture: string | null } })[]
  userRating?: Rating
  userId?: string
}

const categoryColors: Record<string, string> = {
  notes: "bg-chart-1/10 text-chart-1 border-chart-1/20",
  pyq: "bg-chart-2/10 text-chart-2 border-chart-2/20",
  assignment: "bg-chart-3/10 text-chart-3 border-chart-3/20",
  books: "bg-chart-4/10 text-chart-4 border-chart-4/20",
}

export function ResourceDetail({ resource, ratings, userRating, userId }: ResourceDetailProps) {
  const router = useRouter()
  const countedResourceId = useRef<string | null>(null)
  const [rating, setRating] = useState(userRating?.rating || 0)
  const [comment, setComment] = useState(userRating?.comment || "")
  const [hoveredStar, setHoveredStar] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)

  useEffect(() => {
    if (countedResourceId.current === resource.id) return
    countedResourceId.current = resource.id

    void (async () => {
      try {
        const response = await fetchWithCSRF(
          `/api/resources/${resource.id}/view`,
          { method: "POST" },
        )
        if (!response.ok) {
          throw new Error("Failed to record resource detail view")
        }
      } catch (error) {
        console.error("Failed to record resource detail view:", error)
      }
    })()
  }, [resource.id])

  // Safe file name extraction
  const getFileName = (): string => {
    if ("file_name" in resource && resource.file_name) {
      return resource.file_name
    }

    try {
      const urlParts = resource.file_url.split("/")
      const fileName = urlParts[urlParts.length - 1]
      return decodeURIComponent(fileName)
    } catch {
      return `${resource.title}.pdf`
    }
  }

  // Safe PDF detection
  const isPDF =
    resource.file_type === "application/pdf" ||
    getFileName().toLowerCase().endsWith(".pdf")

  const previewUrl = `/api/resources/${resource.id}/preview`
  const uploaderName = getUploaderDisplayName(
    resource.uploaded_by,
    resource.profile_name || resource.profiles?.name,
  )
  const uploaderDetails =
    resource.uploaded_by === null
      ? "Past user"
      : resource.profile_branch || resource.profiles?.branch
        ? `${resource.profile_branch || resource.profiles?.branch} - Sem ${
            resource.profile_semester || resource.profiles?.semester || ""
          }`
        : "Student"

  const handleRatingSubmit = async () => {
    if (!userId || rating === 0) return

    setIsSubmitting(true)
    try {
      const response = await fetchWithCSRF(`/api/resources/${resource.id}/ratings`, {
        method: userRating ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, comment, ratingId: userRating?.id }),
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Failed to submit rating");
      }

      toast.success(userRating ? "Rating updated successfully" : "Rating submitted successfully");
      router.refresh()
    } catch (error) {
      console.error("Failed to submit rating:", error)
      toast.error(error instanceof Error ? error.message : "Failed to submit rating");
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDownload = async () => {
    setIsDownloading(true)

    try {
      const response = await fetchWithCSRF(
        `/api/resources/${resource.id}/download`,
        {
          method: "POST",
        },
      )

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(
          errorData.message || errorData.error || "Download failed",
        )
      }

      // Check if response is JSON (fallback mode) or file blob
      const contentType = response.headers.get("Content-Type")

      if (contentType?.includes("application/json")) {
        // Fallback mode: got URL instead of file
        const data = await response.json()

        if (data.url) {
          const link = document.createElement("a")
          link.href = data.url
          link.download = data.fileName || getFileName()
          link.target = "_blank"
          document.body.appendChild(link)
          link.click()
          document.body.removeChild(link)
        }
      } else {
        // Direct file download
        const blob = await response.blob()
        const url = window.URL.createObjectURL(blob)
        const link = document.createElement("a")
        link.href = url
        link.download = getFileName()
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)

        // Clean up the blob URL
        setTimeout(() => window.URL.revokeObjectURL(url), 100)
      }

      // Refresh to update download count
      router.refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to download file. Please try again.")
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-3">
      <div>
        <Button asChild variant="ghost" className="gap-2 rounded-lg">
          <Link href="/resources">
            <ArrowLeft className="h-4 w-4" />
            Back to Resources
          </Link>
        </Button>
      </div>

      <Tabs defaultValue="preview" className="space-y-2">
        <Card className="rounded-xl border-border/50 bg-card/50">
          <CardContent className="p-3 sm:p-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                    <FileText className="h-5 w-5 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h1 className="break-words text-xl font-bold sm:text-2xl">
                        {resource.title}
                      </h1>
                      <Badge
                        variant="outline"
                        className={`rounded-full ${categoryColors[resource.category]}`}
                      >
                        {resource.category.toUpperCase()}
                      </Badge>
                      <ThemeToggle />
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {resource.subject}
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {resource.semester && (
                    <Badge variant="secondary" className="rounded-full text-xs">
                      Semester {resource.semester}
                    </Badge>
                  )}
                  {resource.branch && (
                    <Badge variant="secondary" className="rounded-full text-xs">
                      {resource.branch}
                    </Badge>
                  )}
                  {resource.tags?.map((tag) => (
                    <Badge
                      key={tag}
                      variant="outline"
                      className="max-w-full break-all rounded-full bg-transparent text-xs"
                    >
                      #{tag}
                    </Badge>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <div className="flex items-center gap-1">
                    <Star className="h-4 w-4 fill-primary text-primary" />
                    <span className="font-medium text-foreground">
                      {resource.average_rating ? Number(resource.average_rating).toFixed(1) : "0.0"}
                    </span>
                    <span>({ratings.length} reviews)</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <Download className="h-4 w-4" />
                    {resource.downloads} downloads
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 flex-col md:items-end">
                <Button
                  onClick={handleDownload}
                  className="h-10 gap-2 rounded-lg"
                  disabled={isDownloading}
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

            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/20 font-medium text-primary">
                    {uploaderName.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {uploaderName}
                    </p>
                    <p>{uploaderDetails}</p>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-1 whitespace-nowrap">
                    <Calendar className="h-3 w-3" />
                    {format(new Date(resource.created_at), "MMM d, yyyy")}
                  </div>
                  <span className="whitespace-nowrap">
                    {resource.file_type?.split("/")[1]?.toUpperCase() || "PDF"}{" "}
                    ·{" "}
                    {resource.file_size
                      ? `${(resource.file_size / 1024 / 1024).toFixed(2)} MB`
                      : "Unknown size"}
                  </span>
                </div>
              </div>

              <TabsList className="grid h-10 w-full grid-cols-3 sm:ml-auto sm:w-[26rem] sm:shrink-0 sm:translate-y-2">
                <TabsTrigger value="preview">Preview</TabsTrigger>
                <TabsTrigger value="details">Details</TabsTrigger>
                <TabsTrigger value="reviews">Reviews ({ratings.length})</TabsTrigger>
              </TabsList>
            </div>
          </CardContent>
        </Card>

        {/* Preview Tab */}
        <TabsContent value="preview" className="mt-0">
          <Card className="rounded-xl border-border/50 bg-card/50">
            <CardContent className="p-3 sm:p-4">
              {isPDF ? (
                <PDFViewer
                  fileUrl={previewUrl}
                  onDownload={handleDownload}
                  showDownloadButton={false}
                  compact
                />
              ) : (
                <div className="rounded-lg border-2 border-dashed border-border/50 bg-muted/20 p-6 sm:p-8">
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
                    <p className="text-sm text-muted-foreground">
                      Use the Download button above to access this file.
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Details Tab */}
        <TabsContent value="details" className="mt-0">
          <Card className="rounded-xl border-border/50 bg-card/50">
            <CardHeader>
              <CardTitle className="text-lg">Description</CardTitle>
            </CardHeader>
            <CardContent>
              {resource.description ? (
                <p className="text-muted-foreground whitespace-pre-wrap">{resource.description}</p>
              ) : (
                <p className="text-center text-muted-foreground py-8">No description provided</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Reviews Tab */}
        <TabsContent value="reviews" className="mt-0 space-y-4">

          {/* Rating Section */}
        {userId && resource.uploaded_by === userId ? (
          <p
            role="status"
            className="text-center text-sm text-muted-foreground"
          >
            You cannot review your own resource.
          </p>
        ) : userId ? (
            <Card className="rounded-xl border-border/50 bg-card/50">
              <CardHeader>
                <CardTitle className="text-lg">Rate this Resource</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      onMouseEnter={() => setHoveredStar(star)}
                      onMouseLeave={() => setHoveredStar(0)}
                      className="transition-transform hover:scale-110"
                      aria-label={`${star} star${star === 1 ? "" : "s"}`}
                    >
                      <Star
                        className={`h-8 w-8 ${
                          star <= (hoveredStar || rating) ? "fill-primary text-primary" : "text-muted-foreground/30"
                        }`}
                      />
                    </button>
                  ))}
                  <span className="ml-2 text-sm text-muted-foreground">
                    {rating > 0 ? `${rating} star${rating > 1 ? "s" : ""}` : "Select rating"}
                  </span>
                </div>
                <Textarea
                  placeholder="Write a review (optional)..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={3}
                  className="rounded-lg bg-background"
                />
                <Button onClick={handleRatingSubmit} disabled={rating === 0 || isSubmitting} className="rounded-lg">
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Submitting...
                    </>
                  ) : userRating ? (
                    "Update Review"
                  ) : (
                    "Submit Review"
                  )}
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {/* Reviews List */}
          <Card className="rounded-xl border-border/50 bg-card/50">
            <CardHeader>
              <CardTitle className="text-lg">All Reviews</CardTitle>
            </CardHeader>
            <CardContent>
              {ratings.length === 0 ? (
                <p className="text-center text-muted-foreground py-8">No reviews yet. Be the first to review!</p>
              ) : (
                <div className="space-y-4">
                  {ratings.map((review) => (
                    <div key={review.id} className="rounded-lg border border-border/50 bg-background/50 p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/20 text-sm font-medium text-primary">
                            {review.profiles?.name?.charAt(0).toUpperCase() || "U"}
                          </div>
                          <div>
                            <p className="font-medium">{review.profiles?.name || "Anonymous"}</p>
                            <div className="flex items-center gap-1">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <Star
                                  key={star}
                                  className={`h-3 w-3 ${
                                    star <= review.rating ? "fill-primary text-primary" : "text-muted-foreground/30"
                                  }`}
                                />
                              ))}
                            </div>
                          </div>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {format(new Date(review.created_at), "MMM d, yyyy")}
                        </span>
                      </div>
                      {review.comment && <p className="mt-3 text-sm text-muted-foreground">{review.comment}</p>}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
