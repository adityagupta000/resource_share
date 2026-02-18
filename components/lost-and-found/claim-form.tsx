"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import { fetchWithCSRF } from "@/lib/csrf";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Send, Loader2, CheckCircle, AlertCircle } from "lucide-react";

interface ClaimFormProps {
  itemId: string;
  isOwner: boolean; // ✅ Add check if current user is item owner
}

export function ClaimForm({ itemId, isOwner }: ClaimFormProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [claimText, setClaimText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // ✅ If user is the owner, show disabled message instead of form
  if (isOwner) {
    return (
      <Card className="rounded-xl border-2 border-sidebar-border p-6 bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800">
        <div className="flex items-center gap-3">
          <AlertCircle className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          <div>
            <h2 className="font-semibold text-blue-900 dark:text-blue-100">
              This is Your Item
            </h2>
            <p className="text-sm text-blue-800 dark:text-blue-200 mt-1">
              You cannot claim your own item. Wait for other users to submit
              claims to review.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  const handleClaimItem = async () => {
    if (!claimText.trim()) return;

    setLoading(true);
    setError("");

    try {
      const response = await fetchWithCSRF(`/api/claims`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: itemId,
          claim_description: claimText,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to submit claim");
      }

      setClaimText("");

      // Show success toast
      toast({
        title: "Success",
        description:
          "Claim submitted successfully! The item owner will review your claim.",
        variant: "default",
      });

      router.refresh();
    } catch (err: any) {
      const errorMessage = err.message || "Error submitting claim";
      setError(errorMessage);

      // Show error toast
      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive",
      });

      console.error("Error submitting claim:", err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="rounded-xl border-2 border-sidebar-border p-6">
      <h2 className="text-xl font-bold mb-4">Claim This Item</h2>
      <p className="text-sidebar-foreground/70 mb-4">
        If this is your item, provide details about it to claim.
      </p>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-100 text-sm">
          {error}
        </div>
      )}

      <Textarea
        placeholder="Describe identifying features of this item (e.g., what's inside, marks, condition, etc.)"
        value={claimText}
        onChange={(e) => setClaimText(e.target.value)}
        className="mb-4 rounded-lg border-2 border-sidebar-border"
        rows={4}
        disabled={loading}
      />

      <Button
        onClick={handleClaimItem}
        disabled={!claimText.trim() || loading}
        className="w-full gap-2 rounded-lg bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90"
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Send className="h-4 w-4" />
        )}
        {loading ? "Submitting..." : "Submit Claim"}
      </Button>
    </Card>
  );
}
