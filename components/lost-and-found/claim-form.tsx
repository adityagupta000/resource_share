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
  isOwner: boolean;
  itemStatus?: "lost" | "found" | "claimed";
  userClaim?: {
    claim_status?: "pending" | "approved" | "rejected";
    claim_description?: string;
    claimed_at?: string;
  };
}

export function ClaimForm({ itemId, isOwner, itemStatus, userClaim }: ClaimFormProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [claimText, setClaimText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // If user is the owner, show disabled message
  if (isOwner) {
    return (
      <Card className="rounded-xl border-2 p-6 bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800">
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

  // If user already claimed, show their claim status
  if (userClaim) {
    return (
      <Card className="rounded-xl border-2 p-6 bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800">
        <div className="flex items-center gap-3 mb-4">
          <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
          <div>
            <h2 className="font-semibold text-green-900 dark:text-green-100">
              Claim Submitted
            </h2>
            <p className="text-sm text-green-800 dark:text-green-200 mt-1">
              Status: <span className="font-medium capitalize">{userClaim.claim_status}</span>
            </p>
          </div>
        </div>
        <div className="p-3 rounded-lg bg-green-100 dark:bg-green-900/30 border border-green-200 dark:border-green-800">
          <p className="text-sm text-green-900 dark:text-green-100">
            Your claim description:
          </p>
          <p className="text-sm text-green-800 dark:text-green-200 mt-2">
            "{userClaim.claim_description}"
          </p>
        </div>
        <p className="text-xs text-green-700 dark:text-green-300 mt-3">
          Submitted on {userClaim.claimed_at
            ? new Date(userClaim.claimed_at).toLocaleDateString()
            : "recently"}
        </p>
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

  const isLostItem = itemStatus === "lost";

  return (
    <Card className="rounded-xl border-2 border-sidebar-border p-6">
      <h2 className="text-xl font-bold mb-4">
        {isLostItem ? "Have Information?" : "Claim This Item"}
      </h2>
      <p className="text-sidebar-foreground/70 mb-4">
        {isLostItem
          ? "If you've seen or found this item, provide information to help the owner."
          : "If this is your item, provide details about it to claim."}
      </p>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-100 text-sm">
          {error}
        </div>
      )}

      <Textarea
        placeholder={
          isLostItem
            ? "Where did you see it? When? Any other helpful information..."
            : "Describe identifying features of this item (e.g., what's inside, marks, condition, etc.)"
        }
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
        {loading ? "Submitting..." : isLostItem ? "Submit Information" : "Submit Claim"}
      </Button>
    </Card>
  );
}
