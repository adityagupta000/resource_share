"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Loader2, Send, MessageSquare } from "lucide-react"
import type { ItemMessage } from "@/lib/types"
import { format } from "date-fns"

interface ItemMessagesProps {
  itemId: string
  itemOwnerId: string
  messages: (ItemMessage & { profiles?: { name: string; profile_picture: string | null } })[]
  userId?: string
}

export function ItemMessages({ itemId, itemOwnerId, messages, userId }: ItemMessagesProps) {
  const router = useRouter()
  const [messageText, setMessageText] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSendMessage = async () => {
    if (!userId || !messageText.trim()) return

    setIsSubmitting(true)
    setError(null)

    try {
      const supabase = createClient()

      const { error: insertError } = await supabase.from("item_messages").insert({
        item_id: itemId,
        sender_id: userId,
        receiver_id: itemOwnerId,
        message_text: messageText.trim(),
      })

      if (insertError) throw insertError

      setMessageText("")
      router.refresh()
    } catch (err) {
      console.error("[v0] Error sending message:", err)
      setError(err instanceof Error ? err.message : "Failed to send message")
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Card className="rounded-xl border-border/50 bg-card/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          Messages ({messages.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Messages List */}
        <div className="max-h-96 overflow-y-auto space-y-3 p-3 bg-background/30 rounded-lg">
          {messages.length === 0 ? (
            <p className="text-center text-muted-foreground py-8 text-sm">
              No messages yet. Be the first to message the owner!
            </p>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-lg p-3 ${
                  msg.sender_id === userId ? "bg-primary/10 ml-8" : "bg-background/50 mr-8"
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <p className="font-medium text-sm">{msg.profiles?.name || "Anonymous"}</p>
                  <span className="text-xs text-muted-foreground">{format(new Date(msg.sent_at), "MMM d, HH:mm")}</span>
                </div>
                <p className="text-sm text-muted-foreground break-words">{msg.message_text}</p>
              </div>
            ))
          )}
        </div>

        {/* Send Message Form */}
        {userId && userId !== itemOwnerId ? (
          <div className="space-y-3 pt-4 border-t border-border/50">
            {error && (
              <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
                {error}
              </div>
            )}
            <Textarea
              placeholder="Send a message to the item owner..."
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
          </div>
        ) : userId === itemOwnerId ? (
          <div className="pt-4 border-t border-border/50 bg-muted/20 p-3 rounded-lg text-sm text-muted-foreground text-center">
            This is your item. Messages from others will appear here.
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
  )
}
