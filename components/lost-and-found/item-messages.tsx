"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { Loader2, MessageSquare, Send } from "lucide-react";
import { fetchWithCSRF } from "@/lib/csrf";
import { useFormDraft } from "@/hooks/use-form-draft";
import type { Claim, ItemMessage } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { useItemConversationSelection } from "@/components/lost-and-found/item-conversation-context";

type ItemMessageWithProfile = ItemMessage & {
  profiles?: { name: string; profile_picture: string | null };
};

type ConversationClaim = Pick<
  Claim,
  | "id"
  | "claimer_id"
  | "claim_status"
  | "claim_description"
  | "claimed_at"
  | "resolved_at"
  | "conversation_opened_at"
> & {
  profiles?: { name: string; profile_picture: string | null };
};

interface ItemMessagesProps {
  itemId: string;
  itemOwnerId: string;
  itemOwnerName: string;
  messages: ItemMessageWithProfile[];
  claims?: ConversationClaim[];
  userClaim?: ConversationClaim;
  itemStatus?: "lost" | "found" | "claimed" | "expired";
  itemExpired?: boolean;
  userId?: string;
  claimStatus?: "pending" | "approved" | "rejected";
}

interface ItemMessageComposerProps {
  itemId: string;
  userId: string;
  otherPartyId: string;
  itemOwnerName: string;
  otherPartyName?: string;
  isOwner: boolean;
  canSendMore: boolean;
  remainingMessages: number;
  focusRequest: number;
  onMessageSent: (message: ItemMessageWithProfile) => void;
  onSent: () => void;
}

export function ItemMessages({
  itemId,
  itemOwnerId,
  itemOwnerName,
  messages,
  claims = [],
  userClaim,
  itemStatus = "found",
  itemExpired = false,
  userId,
  claimStatus,
}: ItemMessagesProps) {
  const router = useRouter();
  const {
    selectedParticipantId,
    focusRequest,
    selectParticipant,
  } = useItemConversationSelection();
  const [localMessages, setLocalMessages] = useState(messages);
  const isOwner = userId === itemOwnerId;

  useEffect(() => {
    setLocalMessages(messages);
  }, [messages]);

  const participants = useMemo(
    () =>
      claims.map((claim) => ({
        id: claim.claimer_id,
        name: claim.profiles?.name || "Claimant",
      })),
    [claims],
  );
  const mostRecentParticipantId =
    [...localMessages]
      .reverse()
      .find((message) => message.sender_id !== itemOwnerId)?.sender_id || null;
  const initialParticipantId =
    participants.find(({ id }) => id === mostRecentParticipantId)?.id ||
    claims.find((claim) => claim.claim_status === "pending")?.claimer_id ||
    participants[0]?.id ||
    null;
  const selectedClaimantIsValid = participants.some(
    ({ id }) => id === selectedParticipantId,
  );
  const activeParticipantId = isOwner
    ? selectedClaimantIsValid
      ? selectedParticipantId
      : initialParticipantId
    : itemOwnerId;
  const activeClaim = isOwner
    ? claims.find((claim) => claim.claimer_id === activeParticipantId)
    : userClaim;
  const currentClaimStatus = activeClaim?.claim_status ?? claimStatus;
  const conversationMessages =
    isOwner && activeParticipantId
      ? localMessages.filter(
          (message) =>
            message.sender_id === activeParticipantId ||
            message.receiver_id === activeParticipantId,
        )
      : isOwner
        ? []
        : localMessages.filter(
            (message) =>
              message.sender_id === userId || message.receiver_id === userId,
          );
  const userMessageCount = conversationMessages.filter(
    (message) => message.sender_id === userId,
  ).length;
  const remainingMessages = Math.max(0, 2 - userMessageCount);
  const canSendMore = isOwner || remainingMessages > 0;
  const otherPartyId = isOwner ? activeParticipantId : itemOwnerId;
  const otherPartyName = isOwner
    ? participants.find(({ id }) => id === activeParticipantId)?.name
    : undefined;
  const itemAcceptsRequests =
    !itemExpired && (itemStatus === "lost" || itemStatus === "found");
  const itemIsClaimed = !itemExpired && itemStatus === "claimed";
  const threadOpened = Boolean(activeClaim?.conversation_opened_at);
  const threadCanReceiveMessages =
    Boolean(activeClaim) &&
    ((currentClaimStatus === "pending" && itemAcceptsRequests) ||
      (currentClaimStatus === "approved" && itemIsClaimed));
  const requesterCanSend =
    threadCanReceiveMessages && threadOpened && !isOwner;
  const ownerCanSend = threadCanReceiveMessages && isOwner;
  const conversationIsClosed =
    itemExpired ||
    itemStatus === "expired" ||
    currentClaimStatus === "rejected" ||
    (currentClaimStatus === "pending" && !itemAcceptsRequests) ||
    (currentClaimStatus === "approved" && !itemIsClaimed);
  const canCompose = Boolean(
    userId && otherPartyId && (ownerCanSend || requesterCanSend),
  );

  useEffect(() => {
    if (
      isOwner &&
      !selectedClaimantIsValid &&
      initialParticipantId
    ) {
      selectParticipant(initialParticipantId);
    }
  }, [
    initialParticipantId,
    isOwner,
    selectParticipant,
    selectedClaimantIsValid,
  ]);

  const stateLabel = currentClaimStatus === "rejected"
    ? "Declined"
    : conversationIsClosed
      ? "Closed"
      : threadOpened
        ? currentClaimStatus === "approved"
          ? "Approved · Open"
          : "Open"
        : isOwner
          ? currentClaimStatus === "approved"
            ? "Approved · Waiting for your reply"
            : "Waiting for your reply"
          : currentClaimStatus === "approved"
            ? "Approved · Waiting for the poster to reply"
            : "Waiting for the poster to reply";

  const readOnlyMessage = conversationIsClosed
    ? currentClaimStatus === "rejected"
      ? "This request was declined. The conversation is read-only."
      : "This conversation is closed. Previous messages remain available."
    : !isOwner && !threadOpened
      ? "Waiting for the poster to reply before you can send messages."
      : null;

  return (
    <Card className="gap-0 rounded-xl border-border/50 bg-card/50 py-0">
      <div className="space-y-3 p-6">
        <h3 className="text-lg font-bold">
          Posted by:{" "}
          <span className="text-primary">{itemOwnerName || "Item Owner"}</span>
        </h3>
        <p className="text-sm text-muted-foreground">
          {isOwner
            ? "Select a request to review its private note and conversation."
            : "Use the request form to contact the poster. Your note is private."}
        </p>
      </div>
      <div className="border-t border-border/50" />
      <div className="space-y-4 p-6">
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          {isOwner && otherPartyName
            ? `Conversation with ${otherPartyName}`
            : isOwner
              ? "Request conversation"
              : "Conversation"}
        </CardTitle>

        {isOwner && participants.length > 0 && (
          <label className="block space-y-2 text-sm font-medium">
            <span className="block">Requester</span>
            <Select
              value={activeParticipantId || ""}
              onValueChange={(participantId) =>
                selectParticipant(participantId || null)
              }
            >
              <SelectTrigger
                aria-label="Conversation participant"
                className="w-full rounded-lg border border-input bg-background px-3 py-2"
              >
                <SelectValue placeholder="Select requester" />
              </SelectTrigger>
              <SelectContent>
                {participants.map((participant) => (
                  <SelectItem key={participant.id} value={participant.id}>
                    {participant.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        )}

        {activeClaim && (
          <div className="space-y-2 rounded-lg border border-border/60 bg-muted/30 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">Request details</p>
              <span className="rounded-full bg-background px-2.5 py-1 text-xs font-medium">
                {stateLabel}
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">
              {activeClaim.claim_description || "No private note provided."}
            </p>
          </div>
        )}

        <ScrollArea className="h-96 w-full rounded-lg bg-background/30 p-3">
          <div className="space-y-3">
            {isOwner && !activeParticipantId ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No requests to display. Each request will have its own private
                conversation here.
              </p>
            ) : conversationMessages.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {isOwner
                  ? "No messages in this request yet. Reply to open the conversation."
                  : "No messages yet. The poster will open the conversation with a reply."}
              </p>
            ) : (
              conversationMessages.map((message) => (
                <div
                  key={message.id}
                  className={`rounded-lg p-3 ${
                    message.sender_id === userId
                      ? "ml-8 bg-primary/10"
                      : "mr-8 bg-background/50"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">
                      {message.profiles?.name || "Anonymous"}
                    </p>
                    <MessageTimestamp sentAt={message.sent_at} />
                  </div>
                  <p className="break-words text-sm text-muted-foreground">
                    {message.message_text}
                  </p>
                </div>
              ))
            )}
          </div>
        </ScrollArea>

        {readOnlyMessage ? (
          <div
            className="rounded-lg border border-border/50 bg-muted/20 p-3 text-center text-sm text-muted-foreground"
            role="status"
          >
            {readOnlyMessage}
          </div>
        ) : canCompose ? (
          <ItemMessageComposer
            key={JSON.stringify([userId, itemId, otherPartyId])}
            itemId={itemId}
            userId={userId!}
            otherPartyId={otherPartyId!}
            itemOwnerName={itemOwnerName}
            otherPartyName={otherPartyName}
            isOwner={isOwner}
            canSendMore={canSendMore}
            remainingMessages={remainingMessages}
            focusRequest={focusRequest}
            onMessageSent={(message) =>
              setLocalMessages((previous) => [...previous, message])
            }
            onSent={() => router.refresh()}
          />
        ) : isOwner ? (
          <div className="rounded-lg border border-border/50 bg-muted/20 p-3 text-center text-sm text-muted-foreground">
            {activeParticipantId
              ? "This request does not have an active conversation."
              : "Select a request to view its conversation."}
          </div>
        ) : userId && !activeClaim ? (
          <div className="rounded-lg border border-border/50 bg-muted/20 p-3 text-center text-sm text-muted-foreground">
            Send a request using the form to start a conversation with the
            poster.
          </div>
        ) : (
          <div className="rounded-lg border border-border/50 bg-muted/20 p-3 text-center text-sm text-muted-foreground">
            <a href="/auth/login" className="text-primary hover:underline">
              Sign in
            </a>{" "}
            to view your conversation
          </div>
        )}
      </div>
    </Card>
  );
}

function MessageTimestamp({ sentAt }: { sentAt: string }) {
  const [formatted, setFormatted] = useState("");

  useEffect(() => {
    setFormatted(format(new Date(sentAt), "MMM d, HH:mm"));
  }, [sentAt]);

  return (
    <time
      dateTime={sentAt}
      className="min-w-[7.5rem] text-right text-xs text-muted-foreground"
    >
      {formatted}
    </time>
  );
}

function ItemMessageComposer({
  itemId,
  userId,
  otherPartyId,
  itemOwnerName,
  otherPartyName,
  isOwner,
  canSendMore,
  remainingMessages,
  focusRequest,
  onMessageSent,
  onSent,
}: ItemMessageComposerProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { formData, setFormData, clearDraft } = useFormDraft(
    `lost-item-message:${itemId}:${otherPartyId}`,
    { messageText: "" },
    { userId },
  );
  const messageText = formData.messageText;

  useEffect(() => {
    if (focusRequest > 0) textareaRef.current?.focus();
  }, [focusRequest]);

  const handleSendMessage = async () => {
    if (!messageText.trim() || isSubmitting) return;

    if (!isOwner && remainingMessages <= 0) {
      toast.error(
        "Message limit reached. You can only send 2 messages per conversation.",
      );
      return;
    }

    setIsSubmitting(true);
    const text = messageText.trim();

    try {
      const response = await fetchWithCSRF("/api/lost-items/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemId,
          receiverId: otherPartyId,
          messageText: text,
        }),
      });

      if (!response.ok) {
        const result = await response.json();
        throw new Error(result.error || "Failed to send message");
      }

      const { message } = (await response.json()) as {
        message?: ItemMessageWithProfile;
      };
      if (message) onMessageSent(message);
      setFormData({ messageText: "" });
      clearDraft();
      toast.success("Message sent");
      onSent();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to send message",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-border/50 pt-4">
      <div className="flex items-center justify-between gap-3">
        {isOwner && otherPartyName ? (
          <p className="text-xs text-muted-foreground">
            Replying to <span className="font-medium">{otherPartyName}</span>
          </p>
        ) : !isOwner && itemOwnerName ? (
          <p className="text-xs text-muted-foreground">
            Messaging <span className="font-medium">{itemOwnerName}</span>
          </p>
        ) : null}
        {!isOwner && (
          <p className="text-xs font-medium text-muted-foreground">
            {remainingMessages} message
            {remainingMessages !== 1 ? "s" : ""} remaining
          </p>
        )}
      </div>
      {canSendMore ? (
        <>
          <Textarea
            ref={textareaRef}
            aria-label={
              isOwner ? "Reply to this request" : "Message the item poster"
            }
            placeholder={
              isOwner
                ? "Reply to this requester..."
                : "Send a message to the item poster..."
            }
            value={messageText}
            maxLength={2000}
            onChange={(event) =>
              setFormData({ messageText: event.target.value })
            }
            rows={3}
            className="rounded-lg bg-background"
            disabled={isSubmitting}
          />
          <Button
            type="button"
            onClick={() => void handleSendMessage()}
            disabled={isSubmitting || !messageText.trim()}
            className="w-full gap-2 rounded-lg"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Send message
              </>
            )}
          </Button>
        </>
      ) : (
        <div className="rounded-lg border border-border/50 bg-muted/20 p-4 text-center">
          <p className="text-sm text-muted-foreground">
            You have reached the 2-message limit for this conversation.
          </p>
        </div>
      )}
    </div>
  );
}
