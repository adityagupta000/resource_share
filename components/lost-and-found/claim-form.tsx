"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useFormDraft } from "@/hooks/use-form-draft";
import { fetchWithCSRF } from "@/lib/csrf";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Hand, Loader2, CheckCircle, AlertCircle } from "lucide-react";

interface ClaimFormProps {
  itemId: string;
  userId?: string;
  isOwner: boolean;
  itemStatus?: "lost" | "found" | "claimed" | "expired";
  itemExpired?: boolean;
  userClaim?: {
    claim_status?: "pending" | "approved" | "rejected";
    claim_description?: string | null;
    claimed_at?: string;
    conversation_opened_at?: string | null;
  };
}

export function ClaimForm({
  itemId,
  userId,
  isOwner,
  itemStatus = "found",
  itemExpired = false,
  userClaim,
}: ClaimFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const submissionInFlight = useRef(false);
  const { formData, setFormData, clearDraft, resetDraft } = useFormDraft(
    `lost-item-claim:${itemId}`,
    { claimText: "" },
    { userId },
  );
  const claimText = formData.claimText;
  const isLostItem = itemStatus === "lost";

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
              You cannot request your own item. Requests from other people will
              appear here for review.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (userClaim || requestSubmitted) {
    const requestStatus = requestSubmitted
      ? "Waiting for the poster to reply"
      : userClaim?.claim_status === "rejected"
        ? "Declined"
        : itemExpired
          ? "Closed"
        : userClaim?.claim_status === "approved"
          ? userClaim.conversation_opened_at
            ? "Approved · conversation open"
            : "Approved · waiting for the poster to reply"
          : userClaim?.conversation_opened_at
            ? "Conversation open"
            : "Waiting for the poster to reply";

    return (
      <Card className="rounded-xl border-2 p-6 bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800">
        <div className="flex items-center gap-3 mb-4">
          <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
          <div>
            <h2 className="font-semibold text-green-900 dark:text-green-100">
              Request sent
            </h2>
            <p className="text-sm text-green-800 dark:text-green-200 mt-1">
              Status: <span className="font-medium">{requestStatus}</span>
            </p>
          </div>
        </div>
        {userClaim?.claim_description && (
          <div className="rounded-lg border border-green-200 bg-green-100 p-3 dark:border-green-800 dark:bg-green-900/30">
            <p className="text-sm text-green-900 dark:text-green-100">
              Your private note:
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-green-800 dark:text-green-200">
              {userClaim.claim_description}
            </p>
          </div>
        )}
        {userClaim?.claimed_at && (
          <p className="mt-3 text-xs text-green-700 dark:text-green-300">
            Sent on {new Date(userClaim.claimed_at).toLocaleDateString()}
          </p>
        )}
      </Card>
    );
  }

  const handleClaimItem = async () => {
    if (submissionInFlight.current || claimText.trim().length < 10) return;

    submissionInFlight.current = true;
    setLoading(true);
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

      setFormData({ claimText: "" });
      clearDraft();
      setRequestSubmitted(true);
      toast.success("Request sent. Waiting for the poster to reply.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error submitting claim");
    } finally {
      submissionInFlight.current = false;
      setLoading(false);
    }
  };

  if (itemExpired || (itemStatus !== "lost" && itemStatus !== "found")) {
    return (
      <Card className="rounded-xl border-2 border-sidebar-border p-6">
        <div className="flex items-center gap-3">
          <AlertCircle className="h-5 w-5 text-muted-foreground" />
          <div>
            <h2 className="font-semibold">Requests are closed</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              This item is no longer accepting requests.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="rounded-xl border-2 border-sidebar-border p-6">
      <h2 className="text-xl font-bold mb-4">
        {isLostItem ? "Have information?" : "Is this your item?"}
      </h2>
      <p className="text-sidebar-foreground/70 mb-4">
        {isLostItem
          ? "Share where and when you saw the item. Your note is private to the poster."
          : "Share a private identifying detail so the poster can verify it is yours."}
      </p>

      {!formOpen ? (
        <Button
          type="button"
          className="w-full gap-2 rounded-lg bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90"
          onClick={() => setFormOpen(true)}
        >
          <Hand className="h-4 w-4" aria-hidden="true" />
          {isLostItem ? "I have information" : "Claim this item"}
        </Button>
      ) : (
        <div className="space-y-3">
          <Textarea
            id="claim-description"
            placeholder={
              isLostItem
                ? "Where did you see it, and when?"
                : "Share a private identifying detail only the owner would know..."
            }
            value={claimText}
            onChange={(event) => setFormData({ claimText: event.target.value })}
            className="rounded-lg border-2 border-sidebar-border"
            rows={4}
            minLength={10}
            maxLength={1000}
            aria-invalid={claimText.length > 0 && claimText.trim().length < 10}
            aria-describedby="claim-description-help"
            disabled={loading}
          />
          <p id="claim-description-help" className="text-xs text-muted-foreground">
            {claimText.trim().length > 0 && claimText.trim().length < 10
              ? "Please provide at least 10 characters."
              : "10–1,000 characters. Only the poster can see this note."}
          </p>

          <div className="flex flex-col gap-3 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={resetDraft}
              disabled={loading}
              className="flex-1"
            >
              Reset
            </Button>
            <Button
              type="button"
              onClick={handleClaimItem}
              disabled={claimText.trim().length < 10 || loading}
              className="flex-1 gap-2 rounded-lg bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {loading ? "Sending request..." : "Send request"}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
