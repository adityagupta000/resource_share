"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Send, MessageSquare } from "lucide-react";
import type { ItemMessage } from "@/lib/types";
import { format } from "date-fns";

interface ItemMessagesProps {
  itemId: string;
  itemOwnerId: string;
  messages: (ItemMessage & {
    profiles?: { name: string; profile_picture: string | null };
  })[];
  userId?: string;
}

export function ItemMessages({
  itemId,
  itemOwnerId,
  messages,
  userId,
}: ItemMessagesProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [messageText, setMessageText] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Optimistic local copy so a sent message shows immediately,
  // instead of waiting on router.refresh() with zero feedback.
  const [localMessages, setLocalMessages] = useState(messages);

  const isOwner = userId === itemOwnerId;

  // Calculate how many messages the current user has sent (max 2 for non-owners)
  const userMessageCount = localMessages.filter(
    (m) => m.sender_id === userId && !isOwner
  ).length;
  const remainingMessages = isOwner ? Infinity : Math.max(0, 2 - userMessageCount);
  const canSendMore = isOwner || remainingMessages > 0;

  // ============================================
  // FIX: the item owner previously had NO way to reply at all —
  // only non-owners got a compose box. Now we figure out who the
  // "other party" in the conversation is:
  //   - for a non-owner, it's always the item owner
  //   - for the owner, it's whoever most recently messaged them
  //     about this item (since an item can have multiple claimers,
  //     each with their own thread with the owner)
  // ============================================
  const otherPartyId = isOwner
    ? [...localMessages].reverse().find((m) => m.sender_id !== itemOwnerId)
        ?.sender_id
    : itemOwnerId;

  const otherPartyName = isOwner
    ? [...localMessages].reverse().find((m) => m.sender_id !== itemOwnerId)
        ?.profiles?.name
    : undefined;

  const canReply = Boolean(userId && otherPartyId);

  const handleSendMessage = async () => {
    if (!userId || !otherPartyId || !messageText.trim()) return;

    // Check message limit for non-owners
    if (!isOwner && remainingMessages <= 0) {
      toast({
        title: "Message limit reached",
        description: "You can only send 2 messages per item.",
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const text = messageText.trim();

    try {
      const response = await fetch("/api/lost-items/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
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

      const { message: data } = await response.json();

      // Show it in the thread immediately — this is the fix for
      // "I sent a message and nothing happened": previously there
      // was no toast and no optimistic update, so a successful send
      // looked identical to a failed one until router.refresh()
      // finished (or silently didn't, if the route was stale).
      if (data) {
        setLocalMessages((prev) => [...prev, data as any]);
      }

      setMessageText("");
      toast({
        title: "Message sent",
        description: "Your message has been delivered.",
      });

      router.refresh();
    } catch (err) {
      console.error("[v0] Error sending message:", err);
      const msg = err instanceof Error ? err.message : "Failed to send message";
      setError(msg);
      toast({
        title: "Message not sent",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="rounded-xl border-border/50 bg-card/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          Messages ({localMessages.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Messages List */}
        <div className="max-h-96 overflow-y-auto space-y-3 p-3 bg-background/30 rounded-lg">
          {localMessages.length === 0 ? (
            <p className="text-center text-muted-foreground py-8 text-sm">
              No messages yet. Be the first to message the owner!
            </p>
          ) : (
            localMessages.map((msg) => (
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
                  <span className="text-xs text-muted-foreground">
                    {format(new Date(msg.sent_at), "MMM d, HH:mm")}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground break-words">
                  {msg.message_text}
                </p>
              </div>
            ))
          )}
        </div>

        {/* Send Message Form */}
        {canReply ? (
          <div className="space-y-3 pt-4 border-t border-border/50">
            <div className="flex items-center justify-between">
              {isOwner && otherPartyName ? (
                <p className="text-xs text-muted-foreground">
                  Replying to {otherPartyName}
                </p>
              ) : !isOwner ? (
                <p className="text-xs text-muted-foreground">
                  Messaging the item owner
                </p>
              ) : null}
              {!isOwner && (
                <p className="text-xs font-medium text-muted-foreground">
                  {remainingMessages} message{remainingMessages !== 1 ? 's' : ''} remaining
                </p>
              )}
            </div>
            {error && (
              <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
                {error}
              </div>
            )}
            {canSendMore ? (
              <>
                <Textarea
                  placeholder={
                    isOwner
                      ? "Reply to this claimer..."
                      : "Send a message to the item owner..."
                  }
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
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
                  You've reached the message limit for this item (2 messages max).
                </p>
              </div>
            )}
          </div>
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
      </CardContent>
    </Card>
  );
}
