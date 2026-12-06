"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { fetchWithCSRF } from "@/lib/csrf";
import { Card, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Loader2, Send, MessageSquare, Mail } from "lucide-react";
import type { ItemMessage } from "@/lib/types";
import { format } from "date-fns";
import { useFormDraft } from "@/hooks/use-form-draft";

type ItemMessageWithProfile = ItemMessage & {
  profiles?: { name: string; profile_picture: string | null };
};

interface ItemMessagesProps {
  itemId: string;
  itemOwnerId: string;
  itemOwnerName: string;
  messages: ItemMessageWithProfile[];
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
  onMessageSent: (message: ItemMessageWithProfile) => void;
  onSent: () => void;
}

export function ItemMessages({
  itemId,
  itemOwnerId,
  itemOwnerName,
  messages,
  userId,
  claimStatus,
}: ItemMessagesProps) {
  const router = useRouter();
  const [selectedParticipantId, setSelectedParticipantId] = useState<string | null>(null);
  // Optimistic local copy so a sent message shows immediately,
  // instead of waiting on router.refresh() with zero feedback.
  const [localMessages, setLocalMessages] = useState(messages);

  const isOwner = userId === itemOwnerId;

  const participants = useMemo(() => {
    const byId = new Map<string, string>();
    for (const message of localMessages) {
      const participantId =
        message.sender_id === itemOwnerId
          ? message.receiver_id
          : message.sender_id;
      if (participantId !== itemOwnerId) {
        byId.set(
          participantId,
          message.sender_id === participantId
            ? message.profiles?.name || "Claimant"
            : byId.get(participantId) || "Claimant",
        );
      }
    }
    return [...byId.entries()].map(([id, name]) => ({ id, name }));
  }, [itemOwnerId, localMessages]);

  const mostRecentParticipantId =
    [...localMessages].reverse().find((message) => message.sender_id !== itemOwnerId)
      ?.sender_id || null;
  const activeParticipantId = isOwner
    ? selectedParticipantId &&
      participants.some(({ id }) => id === selectedParticipantId)
      ? selectedParticipantId
      : mostRecentParticipantId
    : itemOwnerId;
  const conversationMessages = isOwner && activeParticipantId
    ? localMessages.filter(
        (message) =>
          message.sender_id === activeParticipantId ||
          message.receiver_id === activeParticipantId,
      )
    : localMessages;

  const userMessageCount = conversationMessages.filter(
    (message) => message.sender_id === userId,
  ).length;
  const remainingMessages = Math.max(0, 2 - userMessageCount);
  const canSendMore = isOwner || remainingMessages > 0;

  const otherPartyId = isOwner ? activeParticipantId : itemOwnerId;

  const otherPartyName = isOwner
    ? participants.find(({ id }) => id === activeParticipantId)?.name
    : undefined;

  return (
    <Card className="gap-0 rounded-xl border-border/50 bg-card/50 py-0">
      <div className="space-y-4 p-6">
        <h3 className="text-lg font-bold">
          Posted By:{" "}
          <span className="text-red-600 dark:text-red-400">
            {itemOwnerName || "Anonymous User"}
          </span>
        </h3>
        {!isOwner && (
          <Button variant="outline" className="w-full gap-2 rounded-lg">
            <Mail className="h-4 w-4" />
            Contact Owner
          </Button>
        )}
      </div>
      <div className="border-t border-border/50" />
      <div className="space-y-4 p-6">
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          Messages ({conversationMessages.length})
        </CardTitle>
        {isOwner && participants.length > 1 && (
          <label className="block space-y-2 text-sm font-medium">
            Conversation
            <select
              aria-label="Conversation participant"
              className="w-full rounded-lg border border-input bg-background px-3 py-2"
              value={activeParticipantId || ""}
              onChange={(event) => setSelectedParticipantId(event.target.value)}
            >
              {participants.map((participant) => (
                <option key={participant.id} value={participant.id}>
                  {participant.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {/* Messages List */}
        <ScrollArea className="h-96 w-full rounded-lg bg-background/30 p-3">
          <div className="space-y-3">
            {conversationMessages.length === 0 ? (
              <p className="text-center text-muted-foreground py-8 text-sm">
                No messages yet. Be the first to message the owner!
              </p>
            ) : (
              conversationMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-lg p-3 ${
                    msg.sender_id === userId
                      ? "bg-primary/10 ml-8"
                      : "bg-background/50 mr-8"
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <p className="font-medium text-sm">
                      {msg.profiles?.name || "Anonymous"}
                    </p>
                    <MessageTimestamp sentAt={msg.sent_at} />
                  </div>
                  <p className="text-sm text-muted-foreground break-words">
                    {msg.message_text}
                  </p>
                </div>
              ))
            )}
          </div>
        </ScrollArea>

        {/* Send Message Form */}
        {!isOwner && claimStatus === "rejected" ? (
          <div className="pt-4 border-t border-border/50 bg-muted/20 p-3 rounded-lg text-sm text-muted-foreground text-center">
            This claim was not accepted. The conversation is read-only.
          </div>
        ) : userId && otherPartyId ? (
          <ItemMessageComposer
            key={JSON.stringify([userId, itemId, otherPartyId])}
            itemId={itemId}
            userId={userId}
            otherPartyId={otherPartyId}
            itemOwnerName={itemOwnerName}
            otherPartyName={otherPartyName}
            isOwner={isOwner}
            canSendMore={canSendMore}
            remainingMessages={remainingMessages}
            onMessageSent={(message) =>
              setLocalMessages((previous) => [...previous, message])
            }
            onSent={() => router.refresh()}
          />
        ) : isOwner ? (
          <div className="pt-4 border-t border-border/50 bg-muted/20 p-3 rounded-lg text-sm text-muted-foreground text-center">
            No one has messaged you about this item yet.
          </div>
        ) : userId ? (
          <div className="pt-4 border-t border-border/50 bg-muted/20 p-3 rounded-lg text-sm text-muted-foreground text-center">
            Unable to determine recipient. Try refreshing the page.
          </div>
        ) : (
          <div className="pt-4 border-t border-border/50 bg-muted/20 p-3 rounded-lg text-sm text-muted-foreground text-center">
            <a href="/auth/login" className="text-primary hover:underline">
              Sign in
            </a>{" "}
            to send messages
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
  onMessageSent,
  onSent,
}: ItemMessageComposerProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { formData, setFormData, clearDraft } = useFormDraft(
    `lost-item-message:${itemId}:${otherPartyId}`,
    { messageText: "" },
    { userId },
  );
  const messageText = formData.messageText;

  const handleSendMessage = async () => {
    if (!messageText.trim()) return;

    if (!isOwner && remainingMessages <= 0) {
      toast.error("Message limit reached. You can only send 2 messages per conversation.");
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

      // Show it in the thread immediately instead of waiting for router.refresh().
      if (message) {
        onMessageSent(message);
      }

      setFormData({ messageText: "" });
      clearDraft();
      toast.success("Message sent successfully");
      onSent();
    } catch (err) {
      console.error("[v0] Error sending message:", err);
      const msg = err instanceof Error ? err.message : "Failed to send message";
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-3 pt-4 border-t border-border/50">
      <div className="flex items-center justify-between">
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
            {remainingMessages} message{remainingMessages !== 1 ? "s" : ""} remaining
          </p>
        )}
      </div>
      {canSendMore ? (
        <>
          <Textarea
            placeholder={
              isOwner
                ? "Reply to this claimer..."
                : "Send a message to the item owner..."
            }
            value={messageText}
            maxLength={2000}
            onChange={(event) => setFormData({ messageText: event.target.value })}
            rows={3}
            className="rounded-lg bg-background"
            disabled={isSubmitting}
          />
          <Button
            onClick={handleSendMessage}
            disabled={isSubmitting || !messageText.trim()}
            className="w-full rounded-lg gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Send Message
              </>
            )}
          </Button>
        </>
      ) : (
        <div className="p-4 rounded-lg bg-muted/20 border border-border/50 text-center">
          <p className="text-sm text-muted-foreground">
            You've reached the message limit (2 messages max per person).
          </p>
        </div>
      )}
    </div>
  );
}
