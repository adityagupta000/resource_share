"use client"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Mail, MapPin, Clock, ChevronLeft } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import Link from "next/link"
import { ClaimForm } from "@/components/lost-and-found/claim-form"
import { ItemMessages } from "@/components/lost-and-found/item-messages"

async function ItemDetailContent({ itemId }: { itemId: string }) {
  try {
    const supabase = createClient()
    const { data, error } = await supabase
      .from("lost_items")
      .select("*, profiles(name, profile_picture, email, reputation_score)")
      .eq("id", itemId)
      .single()

    if (error) throw error
    const item = data

    if (!item) {
      notFound()
    }

    const { data: messages } = await supabase
      .from("item_messages")
      .select("*, profiles(name, profile_picture)")
      .eq("item_id", itemId)
      .order("sent_at", { ascending: true })

    const {
      data: { user },
    } = await supabase.auth.getUser()

    return (
      <div className="grid gap-6 grid-cols-1 lg:grid-cols-3">
        {/* Main content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Image */}
          {item.item_image_url && (
            <Card className="rounded-xl border-2 border-sidebar-border overflow-hidden">
              <img
                src={item.item_image_url || "/placeholder.svg"}
                alt={item.title}
                className="w-full h-96 object-cover"
              />
            </Card>
          )}

          {/* Details */}
          <Card className="rounded-xl border-2 border-sidebar-border p-6">
            <h1 className="text-3xl font-bold mb-4">{item.title}</h1>

            <div className="mb-6">
              <span
                className={`inline-block rounded-full px-4 py-2 text-sm font-medium ${
                  item.status === "lost"
                    ? "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-100"
                    : item.status === "found"
                      ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100"
                      : "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100"
                }`}
              >
                {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
              </span>
            </div>

            <h2 className="font-semibold mb-2">Description</h2>
            <p className="text-sidebar-foreground/70 mb-6">{item.description}</p>

            <div className="grid gap-4 grid-cols-2 mb-6">
              <div>
                <p className="text-sm text-sidebar-foreground/60 mb-1">Location</p>
                <p className="font-semibold flex items-center gap-2">
                  <MapPin className="h-4 w-4" />
                  {item.location}
                </p>
              </div>
              <div>
                <p className="text-sm text-sidebar-foreground/60 mb-1">Date Posted</p>
                <p className="font-semibold flex items-center gap-2">
                  <Clock className="h-4 w-4" />
                  {new Date(item.created_at).toLocaleDateString()}
                </p>
              </div>
              {item.reward_offered && (
                <div className="col-span-2">
                  <p className="text-sm text-sidebar-foreground/60 mb-1">Reward</p>
                  <p className="font-semibold text-sidebar-primary">{item.reward_offered}</p>
                </div>
              )}
            </div>
          </Card>

          {/* Claim section */}
          <Suspense fallback={<Card className="rounded-xl border-2 border-sidebar-border p-6 animate-pulse h-48" />}>
            <ClaimForm itemId={itemId} />
          </Suspense>

          {/* Messages Section */}
          <ItemMessages itemId={itemId} itemOwnerId={item.user_id} messages={messages || []} userId={user?.id} />
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Owner info */}
          <Card className="rounded-xl border-2 border-sidebar-border p-6">
            <h3 className="font-bold mb-4">Item Owner</h3>
            {item.profiles && (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground font-bold">
                    {item.profiles.name?.charAt(0).toUpperCase() || "U"}
                  </div>
                  <div>
                    <p className="font-semibold">{item.profiles.name}</p>
                    <p className="text-xs text-sidebar-foreground/60">
                      Reputation: {item.profiles.reputation_score || 0}
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  className="w-full gap-2 rounded-lg border-2 border-sidebar-border bg-transparent"
                >
                  <Mail className="h-4 w-4" />
                  Contact Owner
                </Button>
              </div>
            )}
          </Card>

          {/* Category */}
          <Card className="rounded-xl border-2 border-sidebar-border p-6">
            <h3 className="font-bold mb-3">Item Category</h3>
            <p className="text-sm text-sidebar-foreground/70">
              Category: <span className="font-semibold">{item.category}</span>
            </p>
          </Card>
        </div>
      </div>
    )
  } catch (error) {
    console.error("[v0] Error loading item:", error)
    return (
      <Card className="rounded-xl border-border/50 p-6">
        <div className="flex gap-3">
          <Mail className="h-5 w-5 text-red-500 flex-shrink-0" />
          <div>
            <h3 className="font-semibold text-red-900 dark:text-red-100">Error loading item</h3>
            <p className="text-sm text-red-800/70 dark:text-red-200/70">
              Failed to load item details. Please try again later.
            </p>
          </div>
        </div>
      </Card>
    )
  }
}

export default async function ItemDetailPage({ params }: { params: { id: string } }) {
  const itemId = params.id

  return (
    <div className="space-y-6">
      {/* Back button */}
      <Link
        href="/lost-and-found"
        className="flex items-center gap-2 text-primary hover:text-primary/80 transition-colors"
      >
        <ChevronLeft className="h-5 w-5" />
        Back
      </Link>

      <Suspense
        fallback={
          <div className="animate-pulse space-y-6">
            <div className="h-96 bg-accent rounded-xl" />
            <div className="h-48 bg-accent rounded-xl" />
          </div>
        }
      >
        <ItemDetailContent itemId={itemId} />
      </Suspense>
    </div>
  )
}
