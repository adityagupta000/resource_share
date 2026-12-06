"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fetchWithCSRF } from "@/lib/csrf";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Check, X, Loader2, Inbox } from "lucide-react";
import { format } from "date-fns";
import type { Claim } from "@/lib/types";

interface ClaimsListProps {
  claims: (Claim & {
    profiles?: { name: string; profile_picture: string | null };
  })[];
}

export function ClaimsList({ claims }: ClaimsListProps) {
  const router = useRouter();
  const [processingId, setProcessingId] = useState<string | null>(null);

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
        throw new Error(data.error || "Failed to update claim");
      }

      toast.success(
        action === "approve"
          ? "Claim approved. The item is now marked as claimed."
          : "Claim rejected. The claimer has been notified.",
      );

      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update claim");
    } finally {
      setProcessingId(null);
    }
  };

  if (claims.length === 0) {
    return null;
  }

  return (
    <Card className="rounded-xl border-2 border-sidebar-border">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Inbox className="h-5 w-5" />
          Claims on this item ({claims.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {claims.map((claim) => (
          <div
            key={claim.id}
            className="space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">
                  {claim.profiles?.name || "Anonymous"}
                </p>
                <p className="text-xs text-muted-foreground">
                  Claimed <ClaimTimestamp claimedAt={claim.claimed_at} />
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium ${
                  claim.claim_status === "pending"
                    ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-100"
                    : claim.claim_status === "approved"
                      ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100"
                      : "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100"
                }`}
              >
                {claim.claim_status}
              </span>
            </div>

            {claim.claim_description && (
              <p className="text-sm text-muted-foreground">
                {claim.claim_description}
              </p>
            )}

            {claim.claim_status === "pending" && (
              <div className="flex gap-2 pt-1">
                <Button
                  size="sm"
                  className="gap-2 rounded-lg"
                  disabled={processingId === claim.id}
                  onClick={() => handleAction(claim.id, "approve")}
                >
                  {processingId === claim.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-2 rounded-lg"
                  disabled={processingId === claim.id}
                  onClick={() => handleAction(claim.id, "reject")}
                >
                  <X className="h-4 w-4" />
                  Reject
                </Button>
              </div>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function ClaimTimestamp({ claimedAt }: { claimedAt: string }) {
  const [formatted, setFormatted] = useState("");

  useEffect(() => {
    setFormatted(format(new Date(claimedAt), "MMM d, HH:mm"));
  }, [claimedAt]);

  return <time dateTime={claimedAt}>{formatted}</time>;
}
