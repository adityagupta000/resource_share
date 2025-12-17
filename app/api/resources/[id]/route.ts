import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { withAuth } from "@/lib/api-utils"
import { revalidateTag } from "next/cache"
import { CACHE_TAGS } from "@/lib/cache"

// GET /api/resources/:id - Get single resource
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  try {
    const supabase = await createClient()

    const { data, error } = await supabase
      .from("resources")
      .select("*, profiles(name, profile_picture, email)")
      .eq("id", id)
      .single()

    if (error) throw error

    // Increment view count asynchronously (don't wait)
    supabase
      .from("resources")
      .update({ views: (data.views || 0) + 1 })
      .eq("id", id)
      .then(() => revalidateTag(`resource-${id}`))

    return NextResponse.json(data)
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: error.message.includes("not found") ? 404 : 500 })
  }
}

// PATCH /api/resources/:id - Update resource
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  return withAuth(async (userId, supabase) => {
    const body = await request.json()

    // Check ownership
    const { data: resource } = await supabase.from("resources").select("uploaded_by").eq("id", id).single()

    if (!resource || resource.uploaded_by !== userId) {
      throw new Error("Forbidden")
    }

    const { data, error } = await supabase.from("resources").update(body).eq("id", id).select().single()

    if (error) throw error

    // Revalidate cache
    revalidateTag(CACHE_TAGS.RESOURCES)
    revalidateTag(`resource-${id}`)

    return { success: true, data }
  })
}

// DELETE /api/resources/:id - Delete resource
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  return withAuth(async (userId, supabase) => {
    // Check ownership or admin
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", userId).single()

    const { data: resource } = await supabase.from("resources").select("uploaded_by").eq("id", id).single()

    const isOwner = resource?.uploaded_by === userId
    const isAdmin = profile?.role === "admin" || profile?.role === "moderator"

    if (!isOwner && !isAdmin) {
      throw new Error("Forbidden")
    }

    const { error } = await supabase.from("resources").delete().eq("id", id)

    if (error) throw error

    // Revalidate cache
    revalidateTag(CACHE_TAGS.RESOURCES)
    revalidateTag(`resource-${id}`)

    return { success: true }
  })
}
