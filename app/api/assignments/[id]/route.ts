import type { NextRequest } from "next/server"
import { withAuth } from "@/lib/api-utils"
import { revalidateTag } from "next/cache"
import { CACHE_TAGS } from "@/lib/cache"

// PATCH /api/assignments/:id - Update assignment
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  return withAuth(async (userId, supabase) => {
    const body = await request.json()

    // Check ownership
    const { data: assignment } = await supabase.from("assignments").select("user_id").eq("id", id).single()

    if (!assignment || assignment.user_id !== userId) {
      throw new Error("Forbidden")
    }

    const { data, error } = await supabase.from("assignments").update(body).eq("id", id).select().single()

    if (error) throw error

    revalidateTag(CACHE_TAGS.ASSIGNMENTS)
    revalidateTag(`assignments-${userId}`)
    revalidateTag(`dashboard-${userId}`)

    return { success: true, data }
  })
}

// DELETE /api/assignments/:id - Delete assignment
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  return withAuth(async (userId, supabase) => {
    // Check ownership
    const { data: assignment } = await supabase.from("assignments").select("user_id").eq("id", id).single()

    if (!assignment || assignment.user_id !== userId) {
      throw new Error("Forbidden")
    }

    const { error } = await supabase.from("assignments").delete().eq("id", id)

    if (error) throw error

    revalidateTag(CACHE_TAGS.ASSIGNMENTS)
    revalidateTag(`assignments-${userId}`)
    revalidateTag(`dashboard-${userId}`)

    return { success: true }
  })
}
