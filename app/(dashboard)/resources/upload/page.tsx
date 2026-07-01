"use client";

import type React from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { getUser } from "@/lib/auth/client";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { fetchWithCSRF } from "@/lib/csrf"; // <-- ADDED: same helper claim-form.tsx and profile-form.tsx already use
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, Upload, Loader2, FileText, X } from "lucide-react";
import Link from "next/link";

const CATEGORIES = [
  { value: "notes", label: "Notes" },
  { value: "pyq", label: "Previous Year Papers" },
  { value: "assignment", label: "Assignments" },
  { value: "books", label: "Books" },
];

const BRANCHES = [
  "CSE",
  "ECE",
  "EEE",
  "ME",
  "CE",
  "IT",
  "AI/ML",
  "Data Science",
];
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];

export default function UploadResourcePage() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    category: "",
    subject: "",
    semester: "",
    branch: "",
    tags: "",
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      if (selectedFile.size > 50 * 1024 * 1024) {
        setError("File size must be less than 50MB");
        return;
      }
      setFile(selectedFile);
      setError(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const { user } = await getUser();

      if (!user) {
        throw new Error("You must be logged in to upload resources");
      }

      let fileUrl = "";
      let fileName = "";

      // File → Supabase Storage stays client-side and unchanged.
      // Storage isn't part of the Next.js Data Cache, so this was
      // never the source of the delay.
      if (file) {
        const supabase = createSupabaseClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
        );

        fileName = `${Date.now()}-${file.name}`;
        const filePath = `resources/${user.id}/${fileName}`;

        const { data: uploadData, error: uploadError } = await supabase.storage
          .from("resources")
          .upload(filePath, file, {
            cacheControl: "3600",
            upsert: false,
          });

        if (uploadError)
          throw new Error(`Upload failed: ${uploadError.message}`);

        const { data } = supabase.storage
          .from("resources")
          .getPublicUrl(filePath);
        fileUrl = data.publicUrl;
      }

      // ============================================
      // CHANGED: the DB write now goes through POST /api/resources
      // instead of a direct supabase.from("resources").insert(...).
      // That route already calls revalidateTag(CACHE_TAGS.RESOURCES)
      // server-side, so the resources list cache is cleared before
      // this fetch even resolves — no more waiting for it to expire.
      // uploaded_by is set server-side from the authenticated user,
      // so we don't (and shouldn't) send user.id in the body.
      // ============================================
      const response = await fetchWithCSRF("/api/resources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: formData.title,
          description: formData.description,
          category: formData.category,
          subject: formData.subject,
          semester: formData.semester
            ? Number.parseInt(formData.semester)
            : null,
          branch: formData.branch || null,
          file_url: fileUrl,
          file_name: fileName,
          file_size: file?.size || 0,
          file_type: file?.type || "application/pdf",
          tags: formData.tags
            ? formData.tags.split(",").map((t) => t.trim())
            : [],
          downloads: 0,
          views: 0,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to upload resource");
      }

      // ============================================
      // REMOVED: router.refresh() + setTimeout(500ms) hack.
      // router.refresh() never cleared the cache TAG (it only
      // re-runs the Server Component), and the delay just made
      // every upload feel slower without fixing anything. Since
      // the cache is already invalidated server-side by the time
      // this line runs, we can navigate immediately.
      // ============================================
      router.push("/resources?uploaded=true");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to upload resource",
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-4 sm:p-0">
      <Button asChild variant="ghost" className="gap-2 rounded-lg">
        <Link href="/resources">
          <ArrowLeft className="h-4 w-4" />
          Back to Resources
        </Link>
      </Button>

      <Card className="border-border/50 bg-card/50 rounded-xl">
        <CardHeader>
          <CardTitle>Upload Resource</CardTitle>
          <CardDescription>
            Share study materials with your campus community
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* File Upload */}
            <div className="space-y-2">
              <Label>File</Label>
              {file ? (
                <div className="flex items-center gap-3 rounded-lg border border-border bg-background p-3">
                  <FileText className="h-8 w-8 text-primary" />
                  <div className="flex-1 min-w-0">
                    <p className="truncate font-medium">{file.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {(file.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setFile(null)}
                    className="rounded-lg"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <div className="relative">
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.xls,.xlsx"
                    onChange={handleFileChange}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-background p-12 text-center">
                    <Upload className="h-10 w-10 text-muted-foreground" />
                    <p className="mt-2 font-medium">
                      Click to upload or drag and drop
                    </p>
                    <p className="text-sm text-muted-foreground">
                      PDF, DOC, DOCX, PPT, TXT, XLS, XLSX (max 50MB)
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Title */}
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                placeholder="e.g., Data Structures Complete Notes"
                value={formData.title}
                onChange={(e) =>
                  setFormData({ ...formData, title: e.target.value })
                }
                required
                className="bg-background rounded-lg"
              />
            </div>

            {/* Description */}
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                placeholder="Brief description of the resource..."
                value={formData.description}
                onChange={(e) =>
                  setFormData({ ...formData, description: e.target.value })
                }
                rows={3}
                className="bg-background rounded-lg"
              />
            </div>

            {/* Category & Subject */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Category</Label>
                <Select
                  value={formData.category}
                  onValueChange={(value) =>
                    setFormData({ ...formData, category: value })
                  }
                  required
                >
                  <SelectTrigger className="bg-background rounded-lg">
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((cat) => (
                      <SelectItem key={cat.value} value={cat.value}>
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="subject">Subject</Label>
                <Input
                  id="subject"
                  placeholder="e.g., Data Structures"
                  value={formData.subject}
                  onChange={(e) =>
                    setFormData({ ...formData, subject: e.target.value })
                  }
                  required
                  className="bg-background rounded-lg"
                />
              </div>
            </div>

            {/* Semester & Branch */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Semester</Label>
                <Select
                  value={formData.semester}
                  onValueChange={(value) =>
                    setFormData({ ...formData, semester: value })
                  }
                >
                  <SelectTrigger className="bg-background rounded-lg">
                    <SelectValue placeholder="Select semester" />
                  </SelectTrigger>
                  <SelectContent>
                    {SEMESTERS.map((sem) => (
                      <SelectItem key={sem} value={sem.toString()}>
                        Semester {sem}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Branch</Label>
                <Select
                  value={formData.branch}
                  onValueChange={(value) =>
                    setFormData({ ...formData, branch: value })
                  }
                >
                  <SelectTrigger className="bg-background rounded-lg">
                    <SelectValue placeholder="Select branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {BRANCHES.map((branch) => (
                      <SelectItem key={branch} value={branch}>
                        {branch}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Tags */}
            <div className="space-y-2">
              <Label htmlFor="tags">Tags (comma separated)</Label>
              <Input
                id="tags"
                placeholder="e.g., algorithms, trees, graphs"
                value={formData.tags}
                onChange={(e) =>
                  setFormData({ ...formData, tags: e.target.value })
                }
                className="bg-background rounded-lg"
              />
            </div>

            {error && (
              <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
                {error}
              </div>
            )}

            <Button
              type="submit"
              className="w-full rounded-lg"
              disabled={isLoading || !file}
            >
              {isLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Uploading...
                </>
              ) : (
                <>
                  <Upload className="mr-2 h-4 w-4" />
                  Upload Resource
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
