"use client";

import type React from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getUser } from "@/lib/auth/client";
import { fetchWithCSRF } from "@/lib/csrf";
import { useFormDraft } from "@/hooks/use-form-draft";
import { getApiFieldErrors } from "@/lib/api-field-errors";
import { FileUploadError, uploadFile } from "@/lib/storage/client";
import {
  RESOURCE_MAX_BYTES,
  RESOURCE_UPLOAD_ACCEPT,
} from "@/lib/file-validation";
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
import { ThemeToggle } from "@/components/theme-toggle";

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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const { formData, setFormData, clearDraft, resetDraft } = useFormDraft("resource-upload", {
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
      if (selectedFile.size > RESOURCE_MAX_BYTES) {
        setFileError(
          `File must not exceed ${RESOURCE_MAX_BYTES / (1024 * 1024)} MiB. Choose a smaller file.`,
        );
        setFile(null);
        e.target.value = "";
        return;
      }
      setFile(selectedFile);
      setFileError(null);
      setFieldErrors({});
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setFieldErrors({});

    try {
      const { user } = await getUser();

      if (!user) {
        throw new Error("You must be logged in to upload resources");
      }

      let fileReference = "";

      // Upload through the private storage API (S3 in production).
      if (file) {
        const uploadResult = await uploadFile(file, 'resource');
        fileReference = uploadResult.reference;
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
          file_url: fileReference,
          tags: formData.tags
            ? formData.tags.split(",").map((t) => t.trim())
            : [],
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        const apiFieldErrors = getApiFieldErrors(data);
        setFieldErrors(apiFieldErrors);
        if (Object.keys(apiFieldErrors).length === 0) {
          toast.error(data.error || "Failed to upload resource");
        }
        return;
      }

      // ============================================
      // REMOVED: router.refresh() + setTimeout(500ms) hack.
      // router.refresh() never cleared the cache TAG (it only
      // re-runs the Server Component), and the delay just made
      // every upload feel slower without fixing anything. Since
      // the cache is already invalidated server-side by the time
      // this line runs, we can navigate immediately.
      // ============================================
      clearDraft();
      toast.success("Resource uploaded successfully.");
      router.push("/resources?uploaded=true");
    } catch (err) {
      if (err instanceof FileUploadError && err.fieldErrors.file) {
        setFileError(err.fieldErrors.file);
        return;
      }
      toast.error(err instanceof Error ? err.message : "Failed to upload resource");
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
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle>Upload Resource</CardTitle>
              <CardDescription>
                Share study materials with your campus community
              </CardDescription>
            </div>
            <ThemeToggle />
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* File Upload */}
            <div className="space-y-2">
              <Label htmlFor="resource-file">File</Label>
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
                    onClick={() => {
                      setFile(null);
                      setFileError(null);
                    }}
                    className="rounded-lg"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <div className="relative">
                  <input
                    id="resource-file"
                    type="file"
                    accept={RESOURCE_UPLOAD_ACCEPT}
                    onChange={handleFileChange}
                    aria-invalid={Boolean(fileError)}
                    aria-describedby={
                      fileError ? "resource-file-error" : "resource-file-limits"
                    }
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  <div className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed ${fileError ? "border-destructive" : "border-border"} bg-background p-12 text-center`}>
                    <Upload className="h-10 w-10 text-muted-foreground" />
                    <p className="mt-2 font-medium">
                      Click to upload or drag and drop
                    </p>
                    <p className="text-sm text-muted-foreground">
                      <span id="resource-file-limits">PDF, DOC, DOCX, PPT, PPTX, TXT, XLS, XLSX (max {RESOURCE_MAX_BYTES / (1024 * 1024)} MiB). If you refresh, reselect the file.</span>
                    </p>
                  </div>
                </div>
              )}
              {fileError && (
                <p id="resource-file-error" className="text-sm text-destructive">
                  {fileError}
                </p>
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
                maxLength={200}
                aria-invalid={Boolean(fieldErrors.title)}
                aria-describedby={fieldErrors.title ? "title-error" : "title-limit"}
                className="bg-background rounded-lg"
              />
              <p id={fieldErrors.title ? "title-error" : "title-limit"} className={fieldErrors.title ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.title || "3–200 characters."}</p>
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
                maxLength={1000}
                aria-invalid={Boolean(fieldErrors.description)}
                aria-describedby={fieldErrors.description ? "description-error" : "description-limit"}
                className="bg-background rounded-lg"
              />
              <p id={fieldErrors.description ? "description-error" : "description-limit"} className={fieldErrors.description ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.description || "Up to 1,000 characters."}</p>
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
                  aria-invalid={Boolean(fieldErrors.category)}
                  aria-describedby={fieldErrors.category ? "category-error" : undefined}
                >
                  <SelectTrigger className="w-full bg-background rounded-lg">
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
                {fieldErrors.category && <p id="category-error" className="text-sm text-destructive">{fieldErrors.category}</p>}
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
                  maxLength={100}
                  aria-invalid={Boolean(fieldErrors.subject)}
                  aria-describedby={fieldErrors.subject ? "subject-error" : "subject-limit"}
                  className="bg-background rounded-lg"
                />
                <p id={fieldErrors.subject ? "subject-error" : "subject-limit"} className={fieldErrors.subject ? "text-sm text-destructive" : "text-xs text-muted-foreground"}>{fieldErrors.subject || "2–100 characters."}</p>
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
                  aria-invalid={Boolean(fieldErrors.semester)}
                  aria-describedby={fieldErrors.semester ? "semester-error" : undefined}
                >
                  <SelectTrigger className="w-full bg-background rounded-lg">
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
                {fieldErrors.semester && <p id="semester-error" className="text-sm text-destructive">{fieldErrors.semester}</p>}
              </div>

              <div className="space-y-2">
                <Label>Branch</Label>
                <Select
                  value={formData.branch}
                  onValueChange={(value) =>
                    setFormData({ ...formData, branch: value })
                  }
                  aria-invalid={Boolean(fieldErrors.branch)}
                  aria-describedby={fieldErrors.branch ? "branch-error" : undefined}
                >
                  <SelectTrigger className="w-full bg-background rounded-lg">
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
                {fieldErrors.branch && <p id="branch-error" className="text-sm text-destructive">{fieldErrors.branch}</p>}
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
                maxLength={500}
                className="bg-background rounded-lg"
              />
              <p className="text-xs text-muted-foreground">Up to 10 tags; each tag is limited to 50 characters.</p>
            </div>
            <div className="flex gap-3">
              <Button type="button" variant="outline" className="flex-1" onClick={() => { resetDraft(); setFile(null); setFileError(null); setFieldErrors({}); }}>
                Reset
              </Button>
              <Button type="submit" className="flex-1 rounded-lg" disabled={isLoading || !file}>
                {isLoading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Uploading...</> : <><Upload className="mr-2 h-4 w-4" />Upload Resource</>}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
