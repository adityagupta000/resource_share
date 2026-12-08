import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MapPin, Clock, ChevronLeft } from "lucide-react";
import { getUser } from "@/lib/auth/server";
import { query } from "@/lib/database/client";
import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { getPrivateFileReference } from "@/lib/private-file-reference";
import { ClaimForm } from "@/components/lost-and-found/claim-form";
import { ClaimsList } from "@/components/lost-and-found/claims-list";
import { ItemMessages } from "@/components/lost-and-found/item-messages";
import { validateUUID } from "@/lib/authorization";
import { ItemConversationProvider } from "@/components/lost-and-found/item-conversation-context";
import type { Claim } from "@/lib/types";
import { DashboardPageHeader } from "@/components/dashboard/page-header";
import {
  getPreviewLostItemImageReference,
  previewClaims,
  previewLostItems,
  previewMessages,
} from "@/lib/preview/fixtures";

export default async function ItemDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: itemId } = await params;

  // Validate UUID format first
  try {
    validateUUID(itemId);
  } catch {
    notFound();
  }

  // Get authenticated user
  const { user } = await getUser();

  if (!user) {
    notFound();
  }

  const item = user.isPreview
    ? previewLostItems.find((previewItem) => previewItem.id === itemId)
    : (
        await query(
    `SELECT
      li.id,
      li.user_id,
      li.title,
      li.description,
      li.category,
      li.location,
      li.item_image_url,
      li.status,
      li.date_lost,
      li.reward_offered,
      li.created_at,
      li.expires_at,
      p.name,
      p.profile_picture
    FROM lost_items li
    LEFT JOIN profiles p ON li.user_id = p.id
    WHERE li.id = $1
      AND (li.expires_at IS NULL OR li.expires_at > NOW() OR li.user_id = $2)`,
    [itemId, user.id],
        )
      ).rows[0];

  if (!item) {
    notFound();
  }
  const imageReference =
    getPrivateFileReference(item.item_image_url) ??
    (user.isPreview === true
      ? getPreviewLostItemImageReference(item.item_image_url)
      : null);

  const isOwner = user.id === item.user_id;

  const messages = user.isPreview
    ? previewMessages.filter(
        (message) =>
          message.item_id === itemId &&
          (isOwner ||
            message.sender_id === user.id ||
            message.receiver_id === user.id),
      )
    : (
        await query(
          isOwner
      ? `SELECT
      im.id,
      im.item_id,
      im.sender_id,
      im.receiver_id,
      im.message_text,
      im.sent_at,
      p.name,
      p.profile_picture
    FROM item_messages im
    LEFT JOIN profiles p ON im.sender_id = p.id
    WHERE im.item_id = $1
    ORDER BY im.sent_at ASC`
      : `SELECT
      im.id,
      im.item_id,
      im.sender_id,
      im.receiver_id,
      im.message_text,
      im.sent_at,
      p.name,
      p.profile_picture
    FROM item_messages im
    LEFT JOIN profiles p ON im.sender_id = p.id
    WHERE im.item_id = $1
      AND (im.sender_id = $2 OR im.receiver_id = $2)
    ORDER BY im.sent_at ASC`,
          isOwner ? [itemId] : [itemId, user.id],
        )
      ).rows.map((row: any) => ({
        ...row,
        profiles: {
          name: row.name,
          profile_picture: row.profile_picture,
        },
      }));

  // Fetch claims on this item
  type ClaimQueryRow = Omit<Claim, "profiles"> & {
    name: string | null;
    profile_picture: string | null;
  };
  const claims = user.isPreview
    ? previewClaims.filter(
        (claim) =>
          claim.item_id === itemId &&
          (isOwner || claim.claimer_id === user.id),
      )
    : (
        await query<ClaimQueryRow>(
          isOwner
      ? `SELECT
      c.id,
      c.item_id,
      c.claimer_id,
      c.claim_status,
      c.claim_description,
      c.claimed_at,
      c.resolved_at,
      c.conversation_opened_at,
      p.name,
      p.profile_picture
    FROM claims c
    LEFT JOIN profiles p ON c.claimer_id = p.id
    WHERE c.item_id = $1
    ORDER BY c.claimed_at DESC`
      : `SELECT
      c.id,
      c.item_id,
      c.claimer_id,
      c.claim_status,
      c.claim_description,
      c.claimed_at,
      c.resolved_at,
      c.conversation_opened_at,
      p.name,
      p.profile_picture
    FROM claims c
    LEFT JOIN profiles p ON c.claimer_id = p.id
    WHERE c.item_id = $1 AND c.claimer_id = $2
    ORDER BY c.claimed_at DESC`,
          isOwner ? [itemId] : [itemId, user.id],
        )
      ).rows.map((row) => ({
        ...row,
        profiles: {
          name: row.name || "Anonymous",
          profile_picture: row.profile_picture,
        },
      }));

  // Check if current user has already claimed this item
  const userClaim = claims?.find((c) => c.claimer_id === user.id);
  const itemExpired = Boolean(
    item.expires_at && new Date(item.expires_at).getTime() <= Date.now(),
  );

  return (
    <ItemConversationProvider key={itemId}>
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Back button */}
      <Button asChild variant="ghost" className="gap-2 rounded-lg">
        <Link href="/lost-and-found">
          <ChevronLeft className="h-4 w-4" />
          Back to Lost & Found
        </Link>
      </Button>

      <DashboardPageHeader
        title={item.title}
        titleClassName="break-words text-2xl font-bold sm:text-3xl"
      />

      <div className="grid gap-6 grid-cols-1 lg:grid-cols-[1.7fr_1fr]">
        {/* Main content */}
        <div className="space-y-6">
          {/* Header Card with Image & Details Combined */}
          <Card className="rounded-xl border-border/50 bg-card/50 overflow-hidden">
            {/* Image Section */}
            {imageReference && (
              <div className="relative w-full h-80 bg-muted flex items-center justify-center">
                <Image
                  src={imageReference}
                  alt={item.title}
                  fill
                  unoptimized
                  className="object-contain"
                />
              </div>
            )}

            {/* Details Section */}
            <div className="p-6">
              <div className="mb-4">
                <div className="flex gap-2 flex-wrap">
                  <span
                    className={`inline-block rounded-full px-4 py-2 text-sm font-medium ${
                      item.status === "lost"
                        ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200"
                        : item.status === "found"
                          ? "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-200"
                          : "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200"
                    }`}
                  >
                    {item.status.charAt(0).toUpperCase() + item.status.slice(1)}
                  </span>
                  {item.category && (
                    <span className="inline-block rounded-full px-4 py-2 text-sm font-medium bg-muted border border-border/50">
                      {item.category}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <h2 className="font-semibold text-lg mb-2">Description</h2>
                  <p className="text-muted-foreground whitespace-pre-wrap">
                    {item.description}
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2 pt-4 border-t border-border/50">
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">Location</p>
                    <p className="font-medium flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-primary" />
                      {item.location}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">Date Posted</p>
                    <p className="font-medium flex items-center gap-2">
                      <Clock className="h-4 w-4 text-primary" />
                      {new Date(item.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  {item.date_lost && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Date Lost/Found</p>
                      <p className="font-medium">
                        {new Date(item.date_lost).toLocaleDateString()}
                      </p>
                    </div>
                  )}
                  {item.reward_offered && (
                    <div className="space-y-1">
                      <p className="text-sm text-muted-foreground">Reward Offered</p>
                      <p className="font-semibold text-primary text-lg">
                        {item.reward_offered}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Card>

          {/* Claims section — owner only */}
          {isOwner && claims && (
            <ClaimsList
              claims={claims}
              itemStatus={item.status}
              itemExpired={itemExpired}
            />
          )}

          {/* Claim section — non-owners only */}
          {!isOwner && (
            <ClaimForm
              itemId={itemId}
              userId={user.id}
              isOwner={isOwner}
              itemStatus={item.status}
              itemExpired={itemExpired}
              userClaim={userClaim}
            />
          )}

        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          <ItemMessages
            itemId={itemId}
            itemOwnerId={item.user_id}
            itemOwnerName={item.name || "Item Owner"}
            messages={messages || []}
            claims={isOwner ? claims : []}
            userClaim={!isOwner ? userClaim : undefined}
            itemStatus={item.status}
            itemExpired={itemExpired}
            userId={user.id}
          />
        </div>
      </div>
    </div>
    </ItemConversationProvider>
  );
}
