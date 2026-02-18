"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import { fetchWithCSRF } from "@/lib/csrf";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Send, Loader2, CheckCircle, AlertCircle } from "lucide-react";

export function ClaimForm({ itemId }: { itemId: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [claimText, setClaimText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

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
