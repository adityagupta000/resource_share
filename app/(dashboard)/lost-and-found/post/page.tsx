"use client";

import type React from "react";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Textarea } from "@/components/ui/textarea";
import { Upload, ArrowLeft, Loader2 } from "lucide-react";
import Image from "next/image";
import { getUser } from "@/lib/auth/client";
import { fetchWithCSRF } from "@/lib/csrf";
import { toast } from "sonner";
import { useFormDraft } from "@/hooks/use-form-draft";
import { getApiFieldErrors } from "@/lib/api-field-errors";
import { FileUploadError, uploadFile } from "@/lib/storage/client";
import {
  IMAGE_MAX_BYTES,
  IMAGE_UPLOAD_ACCEPT,
} from "@/lib/file-validation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DashboardPageHeader } from "@/components/dashboard/page-header";

export default function PostItemPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [imageError, setImageError] = useState<string | null>(null);
  const [uploadedImage, setUploadedImage] = useState<{
    assetId: string;
    reference: string;
  } | null>(null);

  const { formData, setFormData, clearDraft, resetDraft } = useFormDraft("lost-item-post", {
    title: "",
    description: "",
    category: "other",
    location: "",
    status: "lost",
    reward_offered: "",
    date_lost: "",
  });

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size === 0) {
      setImageError("The selected image is empty. Choose another image.");
      e.target.value = "";
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      setImageError(`Image must not exceed ${IMAGE_MAX_BYTES / (1024 * 1024)} MiB. Choose a smaller image.`);
      e.target.value = "";
      return;
    }

    setUploading(true);
    setImageError(null);
    try {
      // Upload through the same private storage API used by documents.
      const { user } = await getUser();

      if (!user) {
        router.push("/auth/login");
        return;
      }

      const uploadResult = await uploadFile(file, 'image');

      setUploadedImage({
        assetId: uploadResult.assetId,
        reference: uploadResult.reference,
      });
      setImageError(null);
      toast.success("Image uploaded successfully");
    } catch (err) {
      if (err instanceof FileUploadError && err.fieldErrors.file) {
        setImageError(err.fieldErrors.file);
        return;
      }
      toast.error(err instanceof Error ? err.message : "Failed to upload image");
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveImage = async () => {
    if (!uploadedImage) return;

    try {
      const { deleteFile } = await import("@/lib/storage/client");
      await deleteFile(uploadedImage.assetId);
      setUploadedImage(null);
      setImageError(null);
    } catch {
      toast.error("Unable to remove the uploaded image");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFieldErrors({});

    try {
      // ============================================
      // CHANGED: the DB write now goes through the new
      // POST /api/lost-items route instead of a direct
      // supabase.from("lost_items").insert(...). That route
      // calls revalidateTag(CACHE_TAGS.LOST_ITEMS) server-side
      // user_id is set server-side from the authenticated
      // session, so we don't send it in the body.
      // ============================================
      const response = await fetchWithCSRF("/api/lost-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: formData.title,
          description: formData.description,
          category: formData.category,
          location: formData.location,
          status: formData.status,
          reward_offered: formData.reward_offered || null,
          date_lost: formData.date_lost || null,
          item_image_url: uploadedImage?.reference || null,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        const apiFieldErrors = getApiFieldErrors(data);
        setFieldErrors(apiFieldErrors);
        if (Object.keys(apiFieldErrors).length === 0) {
          toast.error(data.error || "Failed to post item");
        }
        return;
      }

      clearDraft();
      toast.success("Item posted successfully!");
      router.push("/lost-and-found");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post item");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <DashboardPageHeader
          title="Post Item"
          description="Fill in the details to post lost or found item"
          titleClassName="text-3xl font-bold"
          descriptionClassName="mt-1 text-sm text-muted-foreground"
          actions={
            <Button type="button" variant="ghost" onClick={() => router.back()}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back
            </Button>
          }
        />

        {/* Form Card */}
        <Card className="rounded-xl border-2 border-sidebar-border p-6 md:p-8 bg-card shadow-lg">
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Image upload */}
            <div>
              <label
                htmlFor="item-image"
                className="block text-sm font-semibold mb-3 text-foreground"
              >
                Item Image
              </label>
              <div className="relative">
                {uploadedImage ? (
                  <div className="relative w-full h-64 rounded-lg overflow-hidden border-2 border-sidebar-border bg-muted flex items-center justify-center">
                    <Image
                      src={uploadedImage.reference}
                      alt="Preview"
                      fill
                      unoptimized
                      className="w-full h-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={handleRemoveImage}
                      className="absolute top-2 right-2 bg-red-500 text-white rounded-md px-3 py-1.5 text-xs font-medium hover:bg-red-600 transition"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <label className={`flex h-64 w-full min-w-0 flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-6 text-center cursor-pointer hover:bg-sidebar-accent/50 transition bg-muted/30 ${imageError ? "border-destructive" : "border-sidebar-border"}`}>
                    <div className="flex min-w-0 max-w-full flex-col items-center justify-center">
                      {uploading ? (
                        <>
                          <Loader2 className="h-8 w-8 animate-spin text-sidebar-primary mb-2" />
                          <p className="text-sm text-sidebar-foreground/70">
                            Uploading...
                          </p>
                        </>
                      ) : (
                        <>
                          <Upload className="h-8 w-8 text-sidebar-primary mb-2" />
                          <p className="max-w-full break-words text-sm font-medium">
                            Click to upload or drag and drop
                          </p>
                          <p className="mt-1 max-w-full break-words text-xs leading-relaxed text-sidebar-foreground/60">
                            <span id="item-image-limits">
                              PNG, JPG, JPEG, GIF, or WebP up to{" "}
                              {IMAGE_MAX_BYTES / (1024 * 1024)} MiB. If you
                              refresh, reselect the image.
                            </span>
                          </p>
                        </>
                      )}
                    </div>
                    <input
                      id="item-image"
                      type="file"
                      className="hidden"
                      accept={IMAGE_UPLOAD_ACCEPT}
                      onChange={handleImageUpload}
                      disabled={uploading}
                      aria-invalid={Boolean(imageError)}
                      aria-describedby={
                        imageError ? "item-image-error" : "item-image-limits"
                      }
                    />
                  </label>
                )}
              </div>
              {imageError && (
                <p id="item-image-error" className="mt-2 text-sm text-destructive">
                  {imageError}
                </p>
              )}
            </div>

            <div className="border-t border-sidebar-border my-6"></div>

            {/* Title */}
            <div>
              <label className="block text-sm font-semibold mb-2 text-foreground">
                Item Title <span className="text-red-500">*</span>
              </label>
              <Input
                type="text"
                placeholder="e.g., Red Backpack, Samsung Galaxy Phone"
                value={formData.title}
                onChange={(e) =>
                  setFormData({ ...formData, title: e.target.value })
                }
                className="rounded-lg border-2 border-sidebar-border focus:border-sidebar-primary"
                required
                maxLength={255}
                aria-invalid={Boolean(fieldErrors.title)}
                aria-describedby={fieldErrors.title ? "title-error" : "title-limit"}
              />
              <p id={fieldErrors.title ? "title-error" : "title-limit"} className={fieldErrors.title ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.title || "3–255 characters."}</p>
            </div>

            {/* Description */}
            <div>
              <label className="block text-sm font-semibold mb-2 text-foreground">
                Description <span className="text-red-500">*</span>
              </label>
              <Textarea
                placeholder="Describe the item in detail (color, brand, distinguishing features, etc.)"
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                className="rounded-lg border-2 border-sidebar-border focus:border-sidebar-primary resize-none"
                rows={4}
                required
                maxLength={2000}
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? "description-error" : "description-limit"}
              />
              <p id={fieldErrors.description ? "description-error" : "description-limit"} className={fieldErrors.description ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.description || "10–2,000 characters."}</p>
            </div>

            {/* Category & Status */}
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold mb-2 text-foreground">
                  Category <span className="text-red-500">*</span>
                </label>
                <Select
                  value={formData.category}
                  onValueChange={(value) =>
                    setFormData({ ...formData, category: value })
                  }
                >
                  <SelectTrigger className="w-full rounded-lg border-2 border-sidebar-border">
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="wallet">Wallet</SelectItem>
                    <SelectItem value="keys">Keys</SelectItem>
                    <SelectItem value="phone">Phone</SelectItem>
                    <SelectItem value="laptop">Laptop</SelectItem>
                    <SelectItem value="accessories">Accessories</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
                {fieldErrors.category && <p className="text-sm text-destructive">{fieldErrors.category}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold mb-2 text-foreground">
                  Status <span className="text-red-500">*</span>
                </label>
                <Select
                  value={formData.status}
                  onValueChange={(value) =>
                    setFormData({ ...formData, status: value })
                  }
                >
                  <SelectTrigger className="w-full rounded-lg border-2 border-sidebar-border">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lost">Lost</SelectItem>
                    <SelectItem value="found">Found</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Location */}
            <div>
              <label className="block text-sm font-semibold mb-2 text-foreground">
                Location <span className="text-red-500">*</span>
              </label>
              <Input
                type="text"
                placeholder="Where was the item lost/found?"
                value={formData.location}
                onChange={(e) =>
                  setFormData({ ...formData, location: e.target.value })
                }
                className="rounded-lg border-2 border-sidebar-border focus:border-sidebar-primary"
                required
                maxLength={255}
                aria-invalid={Boolean(fieldErrors.location)}
                aria-describedby={fieldErrors.location ? "location-error" : "location-limit"}
              />
              <p id={fieldErrors.location ? "location-error" : "location-limit"} className={fieldErrors.location ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.location || "3–255 characters."}</p>
            </div>

            {/* Date Lost */}
            <div>
              <label className="block text-sm font-semibold mb-2 text-foreground">
                Date Lost/Found
              </label>
              <DatePicker
                value={formData.date_lost}
                onChange={(date_lost) =>
                  setFormData({ ...formData, date_lost })
                }
                className="rounded-lg border-2 border-sidebar-border focus:border-sidebar-primary"
                aria-invalid={Boolean(fieldErrors.date_lost)}
                aria-describedby={fieldErrors.date_lost ? "date-error" : undefined}
              />
              {fieldErrors.date_lost && <p id="date-error" className="text-sm text-destructive">{fieldErrors.date_lost}</p>}
            </div>

            {/* Reward */}
            <div>
              <label className="block text-sm font-semibold mb-2 text-foreground">
                Reward (Optional)
              </label>
              <Input
                type="text"
                placeholder="e.g., 500 Rupees or Free Coffee"
                value={formData.reward_offered}
                onChange={(e) =>
                  setFormData({ ...formData, reward_offered: e.target.value })
                }
                className="rounded-lg border-2 border-sidebar-border focus:border-sidebar-primary"
                maxLength={255}
                aria-invalid={Boolean(fieldErrors.reward_offered)}
                aria-describedby={fieldErrors.reward_offered ? "reward-error" : "reward-limit"}
              />
              <p id={fieldErrors.reward_offered ? "reward-error" : "reward-limit"} className={fieldErrors.reward_offered ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.reward_offered || "Up to 255 characters."}</p>
            </div>

            <div className="border-t border-sidebar-border my-6"></div>

            {/* Submit */}
            <div className="flex gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => { resetDraft(); setFieldErrors({}); setImageError(null); setUploadedImage(null); }} className="flex-1 rounded-lg">
                Reset
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => router.back()}
                className="flex-1 rounded-lg border-2 border-sidebar-border hover:bg-sidebar-accent"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  loading ||
                  !formData.title ||
                  !formData.description ||
                  !formData.location
                }
                className="flex-1 rounded-lg bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 gap-2 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {loading ? "Posting..." : "Post Item"}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
