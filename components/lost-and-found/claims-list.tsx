"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { Check, Inbox, Loader2, MessageSquare, X } from "lucide-react";
import { fetchWithCSRF } from "@/lib/csrf";
import type { Claim } from "@/lib/types";
import { useItemConversationSelection } from "@/components/lost-and-found/item-conversation-context";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type ClaimListItem = Omit<Claim, "profiles"> & {
  profiles?: { name: string; profile_picture: string | null };
};

interface ClaimsListProps {
  claims: ClaimListItem[];
  itemStatus: "lost" | "found" | "claimed" | "expired";
  itemExpired?: boolean;
}

export function ClaimsList({
  claims,
  itemStatus,
  itemExpired = false,
}: ClaimsListProps) {
  const router = useRouter();
  const { selectParticipant } = useItemConversationSelection();
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmationClaim, setConfirmationClaim] =
    useState<ClaimListItem | null>(null);

  const pendingCount = claims.filter(
    (claim) => claim.claim_status === "pending",
  ).length;
  const confirmationOpen = confirmationClaim !== null;
  const decisionLabel =
    itemStatus === "lost" ? "Confirm item recovered" : "Approve claim";

  const handleAction = async (
    claimId: string,
    action: "approve" | "reject",
  ) => {
    setProcessingId(claimId);
    try {
      const response = await fetchWithCSRF(`/api/claims/${claimId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || "Failed to update request");
      }

      toast.success(
        action === "approve"
          ? itemStatus === "lost"
            ? "Item recovery confirmed. Other pending requests were declined."
            : "Claim approved. Other pending requests were declined."
          : "Request declined. Other pending requests remain open.",
      );
      setConfirmationClaim(null);
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update request",
      );
    } finally {
      setProcessingId(null);
    }
  };

  if (claims.length === 0) {
    return null;
  }

  const confirmationText =
    itemStatus === "lost"
      ? "Verify the information and confirm the item has actually been recovered. Confirming closes the item to new requests and declines all other pending requests."
      : "Verify the private identifying detail and confirm arrangements for the return. Approving closes the item to new requests and declines all other pending requests.";

  return (
    <>
      <Card className="rounded-xl border-2 border-sidebar-border">
        <CardHeader className="px-4 sm:px-6">
          <CardTitle className="flex flex-wrap items-center gap-2">
            <Inbox className="h-5 w-5" />
            Requests to review
            <span className="text-sm font-normal text-muted-foreground">
              ({pendingCount} pending)
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 px-4 sm:px-6">
          {claims.map((claim) => {
            const pending = claim.claim_status === "pending";
            const isProcessing = processingId === claim.id;
            const state =
              claim.claim_status === "rejected"
                ? "Declined"
                : itemExpired || itemStatus === "expired"
                  ? "Closed"
                  : pending
                    ? itemStatus === "claimed"
                      ? "Closed"
                      : claim.conversation_opened_at
                        ? "Open"
                        : "Waiting for your reply"
                    : claim.conversation_opened_at
                      ? "Approved · Open"
                      : "Approved · Waiting for your reply";

            return (
              <article
                key={claim.id}
                className="space-y-4 border-b border-border/60 pb-5 last:border-b-0 last:pb-0"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-semibold">
                      {claim.profiles?.name || "Anonymous"}
                    </p>
                    <p className="break-words text-xs text-muted-foreground">
                      Submitted{" "}
                      {format(new Date(claim.claimed_at), "MMM d, yyyy 'at' HH:mm")}
                    </p>
                  </div>
                  <span
                    className={`max-w-full self-start whitespace-normal rounded-full px-3 py-1 text-xs font-medium sm:shrink-0 ${
                      claim.claim_status === "pending"
                        ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-100"
                        : claim.claim_status === "approved"
                          ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100"
                          : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {state}
                  </span>
                </div>

                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">
                    Private request note
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                    {claim.claim_description || "No note provided."}
                  </p>
                </div>

                <div className="flex flex-col gap-2 md:flex-row">
                  <Button
                    type="button"
                    size="sm"
                    variant={pending ? "default" : "outline"}
                    className="h-auto min-h-9 w-full min-w-0 whitespace-normal px-3 py-2 text-center leading-snug md:flex-1"
                    onClick={() =>
                      selectParticipant(claim.claimer_id, pending)
                    }
                  >
                    <MessageSquare className="h-4 w-4" />
                    {pending ? "Message" : "View conversation"}
                  </Button>

                  {pending && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-auto min-h-9 w-full min-w-0 whitespace-normal px-3 py-2 text-center leading-snug md:flex-1"
                        disabled={isProcessing}
                        onClick={() => void handleAction(claim.id, "reject")}
                      >
                        {isProcessing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <X className="h-4 w-4" />
                        )}
                        Decline
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-auto min-h-9 w-full min-w-0 whitespace-normal px-3 py-2 text-center leading-snug md:flex-1"
                        disabled={isProcessing || itemStatus === "claimed"}
                        onClick={() => setConfirmationClaim(claim)}
                      >
                        <Check className="h-4 w-4" />
                        {decisionLabel}
                      </Button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </CardContent>
      </Card>

      <AlertDialog
        open={confirmationOpen}
        onOpenChange={(open) => {
          if (!open && !processingId) setConfirmationClaim(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {itemStatus === "lost"
                ? "Confirm item recovered?"
                : "Approve this claim?"}
            </AlertDialogTitle>
            <AlertDialogDescription>{confirmationText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={processingId !== null}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={!confirmationClaim || processingId !== null}
              onClick={(event) => {
                event.preventDefault();
                if (confirmationClaim) {
                  void handleAction(confirmationClaim.id, "approve");
                }
              }}
            >
              {processingId ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              {processingId ? "Confirming..." : decisionLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
