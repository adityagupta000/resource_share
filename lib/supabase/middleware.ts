import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

/**
 * Server middleware utilities for handling auth session updates
 *
 * This function:
 * 1. Creates a Supabase server client with cookie access
 * 2. Automatically refreshes expired tokens
 * 3. Updates cookies with new tokens
 * 4. Returns the updated response with new cookies
 */
export async function updateSession(request: NextRequest) {
  // Create response object
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return response;
  }

  // Create Supabase server client
  const cookieStore = await cookies();
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, {
              ...options,
              httpOnly: true,
              secure: process.env.NODE_ENV === "production",
              sameSite: "lax",
            });
          });
        } catch (error) {
          console.error("[Middleware] Error setting cookies:", error);
        }
      },
    },
  });

  // Refresh session if needed
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      // User is authenticated, token was refreshed if needed by Supabase client
      response.headers.set("x-auth-user", user.id);
    }
  } catch (error) {
    console.error("[Middleware] Error refreshing session:", error);
  }

  return response;
}
