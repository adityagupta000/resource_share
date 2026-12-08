"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { fetchWithCSRF } from "@/lib/csrf";
import type { PreviewRole } from "@/lib/preview/session";

const previewChoices: Array<{ role: PreviewRole; label: string }> = [
  { role: "student", label: "Student preview" },
  { role: "moderator", label: "Moderator preview" },
  { role: "admin", label: "Admin preview" },
];

export function PreviewEntry() {
  const [previewLoading, setPreviewLoading] = useState<PreviewRole | null>(null);

  const enterPreview = async (role: PreviewRole) => {
    setPreviewLoading(role);
    try {
      const response = await fetchWithCSRF("/api/preview/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      if (!response.ok) {
        throw new Error("Could not start the preview. Please try again.");
      }
      window.location.assign(role === "student" ? "/dashboard" : "/admin");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not start preview.",
      );
      setPreviewLoading(null);
    }
  };

  return (
    <Card className="mx-auto max-w-4xl border-border/70 bg-card">
      <CardHeader className="pb-3">
        <CardTitle className="text-xl">Explore CampusConnect</CardTitle>
        <CardDescription>
          Browse sample campus activity as a student, moderator, or admin. No
          account needed.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-2 sm:grid-cols-3">
          {previewChoices.map(({ role, label }) => (
            <Button
              key={role}
              type="button"
              variant="outline"
              className="w-full"
              disabled={previewLoading !== null}
              onClick={() => void enterPreview(role)}
            >
              {previewLoading === role ? "Opening..." : label}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
