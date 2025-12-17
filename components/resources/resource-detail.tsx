"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowLeft,
  Download,
  Star,
  Eye,
  Calendar,
  FileText,
  Loader2,
} from "lucide-react";
import type { Resource, Rating } from "@/lib/types";
import { format } from "date-fns";
import Link from "next/link";

interface ResourceDetailProps {
  resource: Resource & {
    profiles?: {
      id: string;
      name: string;
      profile_picture: string | null;
      semester: number | null;
      branch: string | null;
    };
  };
  ratings: (Rating & {
    profiles?: { name: string; profile_picture: string | null };
  })[];
  userRating?: Rating;
  userId?: string;
}

const categoryColors: Record<string, string> = {
  notes: "bg-chart-1/10 text-chart-1 border-chart-1/20",
  pyq: "bg-chart-2/10 text-chart-2 border-chart-2/20",
  assignment: "bg-chart-3/10 text-chart-3 border-chart-3/20",
  books: "bg-chart-4/10 text-chart-4 border-chart-4/20",
};

export function ResourceDetail({
  resource,
  ratings,
  userRating,
  userId,
}: ResourceDetailProps) {
  const router = useRouter();
  const [rating, setRating] = useState(userRating?.rating || 0);
  const [comment, setComment] = useState(userRating?.comment || "");
  const [hoveredStar, setHoveredStar] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);

  const handleRatingSubmit = async () => {
    if (!userId || rating === 0) return;

    setIsSubmitting(true);
    try {
      const supabase = createClient();

      if (userRating) {
        await supabase
          .from("ratings")
          .update({ rating, comment })
          .eq("id", userRating.id);
      } else {
        await supabase.from("ratings").insert({
          resource_id: resource.id,
          user_id: userId,
          rating,
          comment,
        });
      }

      // Update average rating
      const newAverage =
        (resource.average_rating * ratings.length + rating) /
        (ratings.length + (userRating ? 0 : 1));
      await supabase
        .from("resources")
        .update({ average_rating: newAverage })
        .eq("id", resource.id);

      router.refresh();
    } catch (error) {
      console.error("Failed to submit rating:", error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDownload = async () => {
    setIsDownloading(true);
    try {
      const supabase = createClient();

      await supabase
        .from("resources")
        .update({ downloads: resource.downloads + 1 })
        .eq("id", resource.id);

      window.open(resource.file_url, "_blank");

      router.refresh();
    } catch (error) {
      console.error("Download error:", error);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Button asChild variant="ghost" className="gap-2 rounded-lg">
        <Link href="/resources">
          <ArrowLeft className="h-4 w-4" />
          Back to Resources
        </Link>
      </Button>

      {/* Main Resource Card */}
      <Card className="rounded-xl border-border/50 bg-card/50">
        <CardContent className="p-6">
          <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="flex-1 min-w-0">
              <div className="flex items-start gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                  <FileText className="h-7 w-7 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <Badge
                    variant="outline"
                    className={`mb-2 rounded-full ${
                      categoryColors[resource.category]
                    }`}
                  >
                    {resource.category.toUpperCase()}
                  </Badge>
                  <h1 className="text-2xl font-bold">{resource.title}</h1>
                  <p className="mt-1 text-muted-foreground">
                    {resource.subject}
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-2">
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

              {resource.description && (
                <p className="mt-6 text-muted-foreground">
                  {resource.description}
                </p>
              )}

              <div className="mt-6 flex items-center gap-6 text-sm text-muted-foreground">
                <div className="flex items-center gap-1">
                  <Star className="h-4 w-4 fill-primary text-primary" />
                  <span className="font-medium text-foreground">
                    {resource.average_rating?.toFixed(1) || "0.0"}
                  </span>
                  <span>({ratings.length} reviews)</span>
                </div>
                <div className="flex items-center gap-1">
                  <Download className="h-4 w-4" />
                  {resource.downloads} downloads
                </div>
                <div className="flex items-center gap-1">
                  <Eye className="h-4 w-4" />
                  {resource.views} views
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <Button
                onClick={handleDownload}
                size="lg"
                className="gap-2 rounded-lg"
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
              <p className="text-center text-xs text-muted-foreground">
                {resource.file_type?.split("/")[1]?.toUpperCase() || "PDF"} •{" "}
                {resource.file_size
                  ? `${(resource.file_size / 1024 / 1024).toFixed(2)} MB`
                  : "Unknown size"}
              </p>
            </div>
          </div>

          {/* Uploader info */}
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-border/50 pt-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/20 text-sm font-medium text-primary">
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
        </CardContent>
      </Card>

      {/* Rating Section */}
      {userId && (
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
                >
                  <Star
                    className={`h-8 w-8 transition-colors ${
                      star <= (hoveredStar || rating)
                        ? "fill-yellow-400 text-yellow-400"
                        : "fill-transparent text-yellow-300/40"
                    }`}
                  />
                </button>
              ))}
              <span className="ml-2 text-sm text-muted-foreground">
                {rating > 0
                  ? `${rating} star${rating > 1 ? "s" : ""}`
                  : "Select rating"}
              </span>
            </div>

            <Textarea
              placeholder="Write a review (optional)..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              className="rounded-lg bg-background"
            />
            <Button
              onClick={handleRatingSubmit}
              disabled={rating === 0 || isSubmitting}
              className="rounded-lg"
            >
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
      )}

      {/* Reviews */}
      <Card className="rounded-xl border-border/50 bg-card/50">
        <CardHeader>
          <CardTitle className="text-lg">Reviews ({ratings.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {ratings.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">
              No reviews yet. Be the first to review!
            </p>
          ) : (
            <div className="space-y-4">
              {ratings.map((review) => (
                <div
                  key={review.id}
                  className="rounded-lg border border-border/50 bg-background/50 p-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/20 text-sm font-medium text-primary">
                        {review.profiles?.name?.charAt(0).toUpperCase() || "U"}
                      </div>
                      <div>
                        <p className="font-medium">
                          {review.profiles?.name || "Anonymous"}
                        </p>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`h-3 w-3 ${
                                star <= review.rating
                                  ? "fill-primary text-primary"
                                  : "text-muted-foreground/30"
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
                  {review.comment && (
                    <p className="mt-3 text-sm text-muted-foreground">
                      {review.comment}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
