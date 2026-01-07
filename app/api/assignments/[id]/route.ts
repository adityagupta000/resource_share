// app/api/assignments/[id]/route.ts - FIXED
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import {
  verifyAssignmentOwnership,
  AuthorizationError,
  validateUUID,
} from "@/lib/authorization";

// ✅ PATCH /api/assignments/:id - Update assignment (CSRF Protected)
const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const { id } = await params;

    return withAuth(async (userId, supabase) => {
      try {
        // ✅ Validate UUID format first
        validateUUID(id);

        // ✅ Verify ownership with consistent error message
        await verifyAssignmentOwnership(supabase, userId, id);

        const body = await request.json();

        // Validate input
        if (
          body.status &&
          !["pending", "in-progress", "completed"].includes(body.status)
        ) {
          return NextResponse.json(
            { error: "Invalid status value" },
            { status: 400 }
          );
        }

        if (
          body.priority &&
          !["low", "medium", "high"].includes(body.priority)
        ) {
          return NextResponse.json(
            { error: "Invalid priority value" },
            { status: 400 }
          );
        }

        // Update assignment
        const { data, error } = await supabase
          .from("assignments")
          .update(body)
          .eq("id", id)
          .select()
          .single();

        if (error) throw error;

        // Revalidate caches
        revalidateTag(CACHE_TAGS.ASSIGNMENTS, {});
        revalidateTag(`assignments-${userId}`, {});
        revalidateTag(`dashboard-${userId}`, {});

        return NextResponse.json({ success: true, data });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Assignment not found or access denied" },
            { status: 404 }
          );
        }

        console.error("[API] Assignment update error:", error);
        return NextResponse.json(
          { error: "Failed to update assignment" },
          { status: 500 }
        );
      }
    });
  }
);

const handleDELETE = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const { id } = await params;

    return withAuth(async (userId, supabase) => {
      try {
        validateUUID(id);
        await verifyAssignmentOwnership(supabase, userId, id);

        const { error } = await supabase
          .from("assignments")
          .delete()
          .eq("id", id);

        if (error) throw error;

        revalidateTag(CACHE_TAGS.ASSIGNMENTS, {});
        revalidateTag(`assignments-${userId}`, {});
        revalidateTag(`dashboard-${userId}`, {});

        return NextResponse.json({ success: true });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Assignment not found or access denied" },
            { status: 404 }
          );
        }

        console.error("[API] Assignment delete error:", error);
        return NextResponse.json(
          { error: "Failed to delete assignment" },
          { status: 500 }
        );
      }
    });
  }
);

export { handlePATCH as PATCH, handleDELETE as DELETE };
