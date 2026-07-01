import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    context: { params: Promise<{ id: string }> },
  ) => {
    try {
      const { id: claimId } = await context.params;
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }

      const { action } = await request.json();
      if (action !== "approve" && action !== "reject") {
        return NextResponse.json(
          { error: "Action must be 'approve' or 'reject'" },
          { status: 400 },
        );
      }

      // Fetch the claim along with its item, so we can confirm the
      // current user actually owns the item this claim is on.
      // (RLS also enforces this at the DB level — see
      // "Item owners can update claims" in scripts/007 — this check
      // just lets us return a clean 403 instead of a silent no-op.)
      const { data: claim, error: claimFetchError } = await supabase
        .from("claims")
        .select("*, lost_items(id, user_id, title)")
        .eq("id", claimId)
        .single();

      if (claimFetchError || !claim) {
        return NextResponse.json({ error: "Claim not found" }, { status: 404 });
      }

      const item = (claim as any).lost_items;
      if (!item || item.user_id !== user.id) {
        return NextResponse.json(
          { error: "Only the item owner can review this claim" },
          { status: 403 },
        );
      }

      const newStatus = action === "approve" ? "approved" : "rejected";

      const { data: updatedClaim, error: updateError } = await supabase
        .from("claims")
        .update({
          claim_status: newStatus,
          resolved_at: new Date().toISOString(),
        })
        .eq("id", claimId)
        .select()
        .single();

      if (updateError) throw updateError;

      // Approving a claim also marks the item itself as claimed,
      // so it stops showing up as an open "lost"/"found" listing.
      if (action === "approve") {
        const { error: itemUpdateError } = await supabase
          .from("lost_items")
          .update({ status: "claimed" })
          .eq("id", item.id);

        if (itemUpdateError) throw itemUpdateError;
      }

      // Send a reply message back to the claimer so they see the
      // decision in the same conversation thread, not just a status
      // change they'd have to go looking for.
      const replyText =
        action === "approve"
          ? `Your claim for "${item.title}" has been approved. Please coordinate pickup with the owner.`
          : `Your claim for "${item.title}" was not approved.`;

      const { error: messageError } = await supabase
        .from("item_messages")
        .insert({
          item_id: item.id,
          sender_id: user.id,
          receiver_id: claim.claimer_id,
          message_text: replyText,
        });

      if (messageError) {
        console.error(
          "[API] Failed to send claim decision message:",
          messageError,
        );
      }

      revalidateTag(CACHE_TAGS.LOST_ITEMS, {});
      revalidateTag(`lost-item-${item.id}`, {});
      revalidateTag(CACHE_TAGS.CLAIMS, {});
      revalidateTag(`claims-${claim.claimer_id}`, {});

      return NextResponse.json(updatedClaim, { status: 200 });
    } catch (error: any) {
      console.error("[API] Claim update error:", error);
      return NextResponse.json(
        { error: error.message || "Internal server error" },
        { status: 500 },
      );
    }
  },
);

export { handlePATCH as PATCH };
