import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { withAuth, withRateLimit } from "@/lib/api-utils"
import { revalidateTag } from "next/cache"
import { CACHE_TAGS } from "@/lib/cache"

// GET /api/resources - List resources (cached)
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const category = searchParams.get("category")
  const semester = searchParams.get("semester")
  const branch = searchParams.get("branch")
  const search = searchParams.get("search")

  try {
    const supabase = await createClient()

    let query = supabase
      .from("resources")
      .select("*, profiles(name, profile_picture)")
      .order("created_at", { ascending: false })

    if (category) query = query.eq("category", category)
    if (semester) query = query.eq("semester", Number.parseInt(semester))
    if (branch) query = query.eq("branch", branch)
    if (search) {
      query = query.or(`title.ilike.%${search}%,subject.ilike.%${search}%,description.ilike.%${search}%`)
    }

    const { data, error } = await query.limit(50)

    if (error) throw error

    return NextResponse.json(data)
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

// POST /api/resources - Create resource (with rate limiting)
export async function POST(request: NextRequest) {
  // Rate limit check
  const ip = request.headers.get("x-forwarded-for") || "unknown"
  const rateLimitResult = await withRateLimit(request, `resource-create-${ip}`, 10)

  if (!rateLimitResult.success) {
    return rateLimitResult.response!
  }

  return withAuth(async (userId, supabase) => {
    const body = await request.json()

    // Validate required fields
    if (!body.title || !body.category || !body.semester) {
      throw new Error("Missing required fields")
    }

    const { data, error } = await supabase
      .from("resources")
      .insert({
        ...body,
        uploaded_by: userId,
      })
      .select()
      .single()

    if (error) throw error

    // Revalidate cache
    revalidateTag(CACHE_TAGS.RESOURCES)

    return { success: true, data }
  })
}
