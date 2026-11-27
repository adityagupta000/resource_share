"use client";

import type React from "react";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Upload, ArrowLeft, Loader2 } from "lucide-react";
import Image from "next/image";
import { getUser } from "@/lib/auth/client";
import { fetchWithCSRF } from "@/lib/csrf";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export default function PostItemPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadedImage, setUploadedImage] = useState<{
    assetId: string;
    reference: string;
  } | null>(null);

  const [formData, setFormData] = useState({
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
      toast.error("The selected image is empty");
      e.target.value = "";
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image must not exceed 10 MiB");
      e.target.value = "";
      return;
    }

    setUploading(true);
    try {
      // Image → Supabase Storage stays client-side and unchanged.
      // Storage isn't part of the Next.js Data Cache, so this was
      // never the source of the delay.
      const { user } = await getUser();

      if (!user) {
        router.push("/auth/login");
        return;
      }

      // Upload to local storage
      const { uploadFile } = await import('@/lib/storage/client');

      const uploadResult = await uploadFile(file, 'image');

      setUploadedImage({
        assetId: uploadResult.assetId,
        reference: uploadResult.reference,
      });
      toast.success("Image uploaded successfully");
    } catch (err) {
      console.error("Error uploading image:", err);
      toast.error("Failed to upload image");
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
    } catch {
      toast.error("Unable to remove the uploaded image");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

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
        throw new Error(data.error || "Failed to post item");
      }

      toast.success("Item posted successfully!");
      router.push("/lost-and-found");
    } catch (err) {
      console.error("Error posting item:", err);
      toast.error("Failed to post item");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.back()}
            className="text-sidebar-primary hover:text-sidebar-primary/80"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-3xl font-bold">Post Item</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Fill in the details to post lost or found item
            </p>
          </div>
        </div>

        {/* Form Card */}
        <Card className="rounded-xl border-2 border-sidebar-border p-6 md:p-8 bg-card shadow-lg">
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Image upload */}
            <div>
              <label className="block text-sm font-semibold mb-3 text-foreground">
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
                  <label className="flex flex-col items-center justify-center w-full h-64 border-2 border-dashed border-sidebar-border rounded-lg cursor-pointer hover:bg-sidebar-accent/50 transition bg-muted/30">
                    <div className="flex flex-col items-center justify-center pt-5 pb-6">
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
                          <p className="text-sm font-medium">
                            Click to upload or drag and drop
                          </p>
                          <p className="text-xs text-sidebar-foreground/60 mt-1">
                            PNG, JPG, JPEG, GIF, or WebP up to 10 MiB
                          </p>
                        </>
                      )}
                    </div>
                    <input
                      type="file"
                      className="hidden"
                      accept=".jpg,.jpeg,.png,.gif,.webp,image/jpeg,image/png,image/gif,image/webp"
                      onChange={handleImageUpload}
                      disabled={uploading}
                    />
                  </label>
                )}
              </div>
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
              />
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
              />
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
              />
            </div>

            {/* Date Lost */}
            <div>
              <label className="block text-sm font-semibold mb-2 text-foreground">
                Date Lost/Found
              </label>
              <Input
                type="date"
                value={formData.date_lost}
                onChange={(e) =>
                  setFormData({ ...formData, date_lost: e.target.value })
                }
                className="rounded-lg border-2 border-sidebar-border focus:border-sidebar-primary"
              />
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
              />
            </div>

            <div className="border-t border-sidebar-border my-6"></div>

            {/* Submit */}
            <div className="flex gap-3 pt-2">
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
