// app/api/resources/[id]/route.ts - FIXED
import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { withAuth } from "@/lib/api-utils";
import { withCSRFProtection } from "@/lib/csrf.server";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";
import {
  verifyResourceOwnershipOrAdmin,
  AuthorizationError,
  validateUUID,
} from "@/lib/authorization";

// GET /api/resources/:id - Get single resource (public read)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  try {
    validateUUID(id);

    const supabase = await createClient();

    const { data, error } = await supabase
      .from("resources")
      .select("*, profiles(name, profile_picture, email)")
      .eq("id", id)
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: "Resource not found" },
        { status: 404 }
      );
    }

    // ✅ Increment view count asynchronously (fire and forget)
    supabase
      .from("resources")
      .update({ views: (data.views || 0) + 1 })
      .eq("id", id)
      .then(
        () => revalidateTag(`resource-${id}`, "default"),
        (err) => console.error("Failed to increment views:", err)
      );

    return NextResponse.json(data);
  } catch (error: any) {
    console.error("[API] Resource fetch error:", error);
    return NextResponse.json(
      { error: "Failed to fetch resource" },
      { status: 500 }
    );
  }
}

const handlePATCH = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const { id } = await params;

    return withAuth(async (userId, supabase) => {
      try {
        validateUUID(id);

        await verifyResourceOwnershipOrAdmin(supabase, userId, id);

        const body = await request.json();

        // Validate allowed fields for update
        const allowedFields = [
          "title",
          "description",
          "category",
          "subject",
          "semester",
          "branch",
          "tags",
        ];

        const updateData: any = {};
        for (const field of allowedFields) {
          if (body[field] !== undefined) {
            updateData[field] = body[field];
          }
        }

        if (Object.keys(updateData).length === 0) {
          return NextResponse.json(
            { error: "No valid fields to update" },
            { status: 400 }
          );
        }

        const { data, error } = await supabase
          .from("resources")
          .update(updateData)
          .eq("id", id)
          .select()
          .single();

        if (error) throw error;

        revalidateTag(CACHE_TAGS.RESOURCES, "default");
        revalidateTag(`resource-${id}`, "default");

        return NextResponse.json({ success: true, data });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Resource not found or access denied" },
            { status: 404 }
          );
        }

        console.error("[API] Resource update error:", error);
        return NextResponse.json(
          { error: "Failed to update resource" },
          { status: 500 }
        );
      }
    });
  }
);

// ✅ DELETE /api/resources/:id - Delete resource (CSRF Protected)
const handleDELETE = withCSRFProtection(
  async (
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
  ) => {
    const { id } = await params;

    return withAuth(async (userId, supabase) => {
      try {
        validateUUID(id);

        await verifyResourceOwnershipOrAdmin(supabase, userId, id);

        // Get file path before deleting record
        const { data: resource } = await supabase
          .from("resources")
          .select("file_url, uploaded_by")
          .eq("id", id)
          .single();

        // Delete database record
        const { error } = await supabase
          .from("resources")
          .delete()
          .eq("id", id);

        if (error) throw error;

        // ✅ Delete file from storage (fire and forget)
        if (resource?.file_url) {
          const filePath = resource.file_url.split("/").slice(-3).join("/");
          supabase.storage
            .from("resources")
            .remove([filePath])
            .catch((err: any) =>
              console.error("Failed to delete file from storage:", err)
            );
        }

        revalidateTag(CACHE_TAGS.RESOURCES, "default");
        revalidateTag(`resource-${id}`, "default");

        return NextResponse.json({ success: true });
      } catch (error) {
        if (error instanceof AuthorizationError) {
          return NextResponse.json(
            { error: "Resource not found or access denied" },
            { status: 404 }
          );
        }

        console.error("[API] Resource delete error:", error);
        return NextResponse.json(
          { error: "Failed to delete resource" },
          { status: 500 }
        );
      }
    });
  }
);

export { handlePATCH as PATCH, handleDELETE as DELETE };
