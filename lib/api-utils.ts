import { createClient } from "@/lib/supabase/server"
import { type NextRequest, NextResponse } from "next/server"
import { apiLimiter } from "@/lib/rate-limit"

export async function withAuth<T>(handler: (userId: string, supabase: any) => Promise<T>): Promise<NextResponse> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const result = await handler(user.id, supabase)
    return NextResponse.json(result)
  } catch (error: any) {
    console.error("[API Error]", error)
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 })
  }
}

export async function withRateLimit(
  request: NextRequest,
  identifier: string,
  limit = 100,
): Promise<{ success: boolean; response?: NextResponse }> {
  const result = await apiLimiter.check(identifier, limit)

  if (!result.success) {
    return {
      success: false,
      response: NextResponse.json(
        { error: "Too many requests. Please try again later." },
        {
          status: 429,
          headers: {
            "X-RateLimit-Limit": limit.toString(),
            "X-RateLimit-Remaining": "0",
          },
        },
      ),
    }
  }

  return { success: true }
}

export async function withAdminAuth<T>(handler: (userId: string, supabase: any) => Promise<T>): Promise<NextResponse> {
  try {
    const supabase = await createClient()
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser()

    if (error || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    // Check if user is admin/moderator
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single()

    if (!profile || (profile.role !== "admin" && profile.role !== "moderator")) {
      return NextResponse.json({ error: "Forbidden: Admin access required" }, { status: 403 })
    }

    const result = await handler(user.id, supabase)
    return NextResponse.json(result)
  } catch (error: any) {
    console.error("[API Error]", error)
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 })
  }
}
