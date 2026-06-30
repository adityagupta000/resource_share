// lib/supabase/server.ts - FIXED FOR EMAIL CONFIRMATION
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();

  const supabaseUrl = (process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL)!;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      "Missing Supabase environment variables. Please ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are set.",
    );
  }

  return createServerClient(supabaseUrl, supabaseKey, {
    auth: {
      // Must match the storageKey used in the browser client (lib/supabase/client.ts)
      // so cookies written by the browser are readable by the server, regardless of
      // whether different URLs are used (localhost vs host.docker.internal).
      storageKey: "sb-campusconnect-auth",
    },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch (error) {
          console.warn("Could not set cookies:", error);
        }
      },
    },
  });
}
