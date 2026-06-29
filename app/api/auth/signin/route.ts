/**
 * Server-side authentication endpoint
 * Handles login WITHOUT CORS issues by doing auth server-side
 * More secure than client-side auth as it keeps credentials isolated
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loginSchema } from "@/lib/validation";
import type { z } from "zod";

export async function POST(request: NextRequest) {
  try {
    // Parse request body
    const body = await request.json();

    // Validate inputs using schema
    const validationResult = loginSchema.safeParse(body);
    if (!validationResult.success) {
      const firstError = validationResult.error.errors[0];
      return NextResponse.json(
        { error: firstError.message || "Validation failed" },
        { status: 400 },
      );
    }

    const { email, password } = validationResult.data;

    // Create server-side Supabase client
    // This automatically handles cookies via the server-side cookie adapter
    const supabase = await createClient();

    console.log("[Auth] Attempting login for:", email);

    // Sign in with credentials (server-side, no CORS issues)
    const { data, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (authError) {
      console.error("[Auth] Login failed:", authError.message);
      return NextResponse.json(
        { error: authError.message || "Invalid email or password" },
        { status: 401 },
      );
    }

    if (!data.user || !data.session) {
      console.error("[Auth] No user or session returned");
      return NextResponse.json(
        { error: "Authentication failed. Please try again." },
        { status: 401 },
      );
    }

    console.log("[Auth] Login successful for user:", data.user.id);

    // Update last login timestamp (fire and forget)
    supabase
      .from("profiles")
      .update({ last_login: new Date().toISOString() })
      .eq("id", data.user.id)
      .then(
        () => console.log("[Auth] Last login updated"),
        (err) => console.warn("[Auth] Failed to update last login:", err),
      );

    // Return success with user info
    // The server client automatically sets cookies, so no need to do it manually
    return NextResponse.json(
      {
        success: true,
        user: {
          id: data.user.id,
          email: data.user.email,
        },
        message: "Login successful",
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("[Auth] Unexpected error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred",
      },
      { status: 500 },
    );
  }
}
